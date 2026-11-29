import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { round } from '../amm.js';
import { config } from '../config.js';
import { shortValueOf } from '../shorts.js';

// Friends, reactions to friends' trades, and short messages. All endpoints need a login.
//
// Friendship flow: A sends a request to B (pending) → B accepts (accepted) or declines (deleted).
// If B had already sent A a request, A's request accepts it straight away.
// Reactions and messages are only allowed between accepted friends.

export const REACTIONS = ['rocket', 'fire', 'diamond', 'laugh', 'skull', 'eyes'];
const MAX_MESSAGE = 140;

const toIso = (t) => (t ? t.replace(' ', 'T') + 'Z' : null);
const limitFrom = (raw, dflt, max) => Math.min(Math.max(Number(raw) || dflt, 1), max);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function socialRoutes(db) {
  const r = Router();
  // Login required, but only on this router's own paths (so unknown /api paths still 404).
  r.use(['/friends', '/trades/:id/reactions', '/messages', '/social', '/achievements'], requireAuth);

  const findUser = db.prepare('SELECT id, username FROM users WHERE username = ?');
  const friendshipBetween = db.prepare(`
    SELECT * FROM friendships
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`);
  const areFriends = (a, b) => friendshipBetween.get(a, b, b, a)?.status === 'accepted';

  // ---------- friends ----------

  // Your friends plus pending requests in both directions.
  r.get('/friends', (req, res) => {
    const me = req.user.id;
    const rows = db
      .prepare(`
        SELECT f.id AS request_id, f.status, f.created_at, f.responded_at,
               f.requester_id, u.id AS user_id, u.username
        FROM friendships f
        JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
        WHERE f.requester_id = ? OR f.addressee_id = ?
        ORDER BY u.username COLLATE NOCASE`)
      .all(me, me, me);
    const friends = [];
    const incoming = [];
    const outgoing = [];
    for (const row of rows) {
      const person = { id: row.user_id, username: row.username };
      if (row.status === 'accepted') friends.push({ ...person, since: toIso(row.responded_at ?? row.created_at) });
      else if (row.requester_id === me) outgoing.push({ requestId: row.request_id, ...person, createdAt: toIso(row.created_at) });
      else incoming.push({ requestId: row.request_id, ...person, createdAt: toIso(row.created_at) });
    }
    res.json({ friends, incoming, outgoing });
  });

  // Send a friend request by username. Body: { username }
  r.post('/friends/requests', (req, res) => {
    const me = req.user.id;
    const target = typeof req.body?.username === 'string' ? findUser.get(req.body.username.trim()) : null;
    if (!target) throw new HttpError(404, 'No user with that username');
    if (target.id === me) throw new HttpError(400, "You can't add yourself");

    const existing = friendshipBetween.get(me, target.id, target.id, me);
    if (existing?.status === 'accepted') throw new HttpError(409, `You're already friends with ${target.username}`);
    if (existing && existing.requester_id === me) throw new HttpError(409, `You already sent ${target.username} a request`);
    if (existing) {
      // They asked first: accept their request.
      db.prepare("UPDATE friendships SET status = 'accepted', responded_at = datetime('now') WHERE id = ?").run(existing.id);
      return res.json({ status: 'accepted', friend: target });
    }
    db.prepare('INSERT INTO friendships (requester_id, addressee_id) VALUES (?, ?)').run(me, target.id);
    res.status(201).json({ status: 'pending', friend: target });
  });

  const findRequest = db.prepare("SELECT * FROM friendships WHERE id = ? AND status = 'pending'");

  // Accept a request someone sent you.
  r.post('/friends/requests/:id/accept', (req, res) => {
    const request = findRequest.get(Number(req.params.id));
    if (!request || request.addressee_id !== req.user.id) throw new HttpError(404, 'Friend request not found');
    db.prepare("UPDATE friendships SET status = 'accepted', responded_at = datetime('now') WHERE id = ?").run(request.id);
    res.json({ ok: true });
  });

  // Decline a request sent to you, or cancel one you sent.
  r.post('/friends/requests/:id/decline', (req, res) => {
    const request = findRequest.get(Number(req.params.id));
    const me = req.user.id;
    if (!request || (request.addressee_id !== me && request.requester_id !== me)) {
      throw new HttpError(404, 'Friend request not found');
    }
    db.prepare('DELETE FROM friendships WHERE id = ?').run(request.id);
    res.json({ ok: true });
  });

  // Unfriend someone.
  r.delete('/friends/:userId', (req, res) => {
    const other = Number(req.params.userId);
    const { changes } = db
      .prepare(`DELETE FROM friendships WHERE status = 'accepted'
        AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`)
      .run(req.user.id, other, other, req.user.id);
    if (!changes) throw new HttpError(404, "You're not friends with that user");
    res.json({ ok: true });
  });

  // ---------- friends' trades + reactions ----------

  const reactionSummary = db.prepare('SELECT reaction, COUNT(*) AS n FROM reactions WHERE trade_id = ? GROUP BY reaction');
  const myReaction = db.prepare('SELECT reaction FROM reactions WHERE trade_id = ? AND user_id = ?');
  const summarise = (tradeId, me) => {
    const counts = Object.fromEntries(reactionSummary.all(tradeId).map((row) => [row.reaction, row.n]));
    return { reactions: counts, myReaction: myReaction.get(tradeId, me)?.reaction ?? null };
  };

  // Recent trades made by your friends, with reaction counts. ?limit=30
  r.get('/friends/feed', (req, res) => {
    const me = req.user.id;
    const rows = db
      .prepare(`
        SELECT t.id, t.side, t.shares, t.aura_amount, t.price_per_share, t.created_at,
               u.id AS user_id, u.username, s.symbol, s.name
        FROM trades t
        JOIN users u  ON u.id = t.user_id
        JOIN stocks s ON s.id = t.stock_id
        WHERE t.user_id IN (
          SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
          FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)
        )
        ORDER BY t.id DESC LIMIT ?`)
      .all(me, me, me, limitFrom(req.query.limit, 30, 100));
    res.json({
      feed: rows.map((t) => ({
        id: t.id,
        user: { id: t.user_id, username: t.username },
        symbol: t.symbol,
        name: t.name,
        side: t.side,
        shares: round(t.shares),
        auraAmount: round(t.aura_amount, 2),
        pricePerShare: round(t.price_per_share),
        createdAt: toIso(t.created_at),
        ...summarise(t.id, me),
      })),
    });
  });

  const findTrade = db.prepare('SELECT id, user_id FROM trades WHERE id = ?');
  function friendTrade(req) {
    const trade = findTrade.get(Number(req.params.id));
    if (!trade) throw new HttpError(404, 'Trade not found');
    if (trade.user_id === req.user.id) throw new HttpError(400, "You can't react to your own trade");
    if (!areFriends(req.user.id, trade.user_id)) throw new HttpError(403, 'You can only react to friends’ trades');
    return trade;
  }

  // React to a friend's trade (replaces your previous reaction). Body: { reaction }
  r.post('/trades/:id/reactions', (req, res) => {
    const trade = friendTrade(req);
    const reaction = req.body?.reaction;
    if (!REACTIONS.includes(reaction)) throw new HttpError(400, `reaction must be one of ${REACTIONS.join(', ')}`);
    db.prepare(`
      INSERT INTO reactions (trade_id, user_id, reaction) VALUES (?, ?, ?)
      ON CONFLICT (trade_id, user_id) DO UPDATE SET reaction = excluded.reaction, created_at = datetime('now'), read_at = NULL`)
      .run(trade.id, req.user.id, reaction);
    res.json(summarise(trade.id, req.user.id));
  });

  // Remove your reaction from a friend's trade.
  r.delete('/trades/:id/reactions', (req, res) => {
    const trade = friendTrade(req);
    db.prepare('DELETE FROM reactions WHERE trade_id = ? AND user_id = ?').run(trade.id, req.user.id);
    res.json(summarise(trade.id, req.user.id));
  });

  // ---------- messages ----------

  // Send a friend a short message, optionally about one of their trades.
  // Body: { to: username, body, tradeId? }
  r.post('/messages', (req, res) => {
    const me = req.user.id;
    const to = typeof req.body?.to === 'string' ? findUser.get(req.body.to.trim()) : null;
    if (!to) throw new HttpError(404, 'No user with that username');
    if (to.id === me) throw new HttpError(400, "You can't message yourself");
    if (!areFriends(me, to.id)) throw new HttpError(403, 'You can only message friends');
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > MAX_MESSAGE) throw new HttpError(400, `Message must be 1-${MAX_MESSAGE} characters`);

    let tradeId = null;
    if (req.body?.tradeId != null) {
      const trade = findTrade.get(Number(req.body.tradeId));
      if (!trade || (trade.user_id !== to.id && trade.user_id !== me)) throw new HttpError(400, 'That trade is not yours or theirs');
      tradeId = trade.id;
    }
    const { lastInsertRowid } = db
      .prepare('INSERT INTO messages (from_user_id, to_user_id, body, trade_id) VALUES (?, ?, ?, ?)')
      .run(me, to.id, body, tradeId);
    res.status(201).json({ message: publicMessage(db, Number(lastInsertRowid)) });
  });

  // Conversation with one friend, oldest first. ?with=username&limit=50
  r.get('/messages', (req, res) => {
    const me = req.user.id;
    const other = typeof req.query.with === 'string' ? findUser.get(req.query.with) : null;
    if (!other) throw new HttpError(404, 'No user with that username');
    const ids = db
      .prepare(`SELECT id FROM messages
        WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)
        ORDER BY id DESC LIMIT ?`)
      .all(me, other.id, other.id, me, limitFrom(req.query.limit, 50, 200));
    res.json({ messages: ids.reverse().map((row) => publicMessage(db, row.id)) });
  });

  // ---------- chat: conversation list, timeline, mark read ----------

  const lastMessageWith = db.prepare(`SELECT id, created_at FROM messages
    WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)
    ORDER BY id DESC LIMIT 1`);
  const lastReactionWith = db.prepare(`
    SELECT r.id, r.reaction, r.created_at, r.user_id, t.side, t.shares, s.symbol
    FROM reactions r JOIN trades t ON t.id = r.trade_id JOIN stocks s ON s.id = t.stock_id
    WHERE (r.user_id = ? AND t.user_id = ?) OR (r.user_id = ? AND t.user_id = ?)
    ORDER BY r.created_at DESC, r.id DESC LIMIT 1`);
  const unreadFrom = db.prepare(`SELECT
      (SELECT COUNT(*) FROM messages WHERE from_user_id = ? AND to_user_id = ? AND read_at IS NULL) +
      (SELECT COUNT(*) FROM reactions r JOIN trades t ON t.id = r.trade_id
        WHERE r.user_id = ? AND t.user_id = ? AND r.read_at IS NULL) AS n`);

  // Everyone you can chat with: your friends plus anyone you've messaged before.
  // Most recent conversation first; friends you haven't talked to yet come last.
  r.get('/messages/threads', (req, res) => {
    const me = req.user.id;
    const people = db
      .prepare(`
        SELECT u.id, u.username, MAX(src.friend) AS friend FROM (
          SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS id, 1 AS friend
            FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)
          UNION ALL
          SELECT CASE WHEN from_user_id = ? THEN to_user_id ELSE from_user_id END AS id, 0 AS friend
            FROM messages WHERE from_user_id = ? OR to_user_id = ?
        ) src JOIN users u ON u.id = src.id
        GROUP BY u.id`)
      .all(me, me, me, me, me, me);

    const threads = people.map((p) => {
      const m = lastMessageWith.get(me, p.id, p.id, me);
      const rx = lastReactionWith.get(me, p.id, p.id, me);
      let last = null;
      const msgAt = m ? m.created_at : null;
      const rxAt = rx ? rx.created_at : null;
      if (msgAt && (!rxAt || msgAt >= rxAt)) {
        const pm = publicMessage(db, m.id);
        last = { type: 'message', mine: pm.from.id === me, body: pm.body, createdAt: pm.createdAt };
      } else if (rx) {
        last = { type: 'reaction', mine: rx.user_id === me, reaction: rx.reaction, trade: { side: rx.side, shares: round(rx.shares), symbol: rx.symbol }, createdAt: toIso(rx.created_at) };
      }
      return { user: { id: p.id, username: p.username }, friend: Boolean(p.friend), last, unread: unreadFrom.get(p.id, me, p.id, me).n };
    });
    threads.sort((a, b) => {
      if (a.last && b.last) return b.last.createdAt.localeCompare(a.last.createdAt);
      if (a.last || b.last) return a.last ? -1 : 1;
      return a.user.username.localeCompare(b.user.username, undefined, { sensitivity: 'base' });
    });
    res.json({ threads });
  });

  // One conversation as a chat timeline, oldest first: messages both ways, plus reactions
  // to each other's trades. ?with=username&limit=100
  r.get('/messages/thread', (req, res) => {
    const me = req.user.id;
    const other = typeof req.query.with === 'string' ? findUser.get(req.query.with) : null;
    if (!other) throw new HttpError(404, 'No user with that username');
    const limit = limitFrom(req.query.limit, 100, 300);

    const messages = db
      .prepare(`SELECT id FROM messages
        WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)
        ORDER BY id DESC LIMIT ?`)
      .all(me, other.id, other.id, me, limit)
      .map((row) => {
        const m = publicMessage(db, row.id);
        return { type: 'message', ...m, id: `m${m.id}`, mine: m.from.id === me };
      });
    const reactions = db
      .prepare(`
        SELECT r.id, r.reaction, r.created_at, r.read_at, r.user_id, t.id AS trade_id, t.side, t.shares, s.symbol
        FROM reactions r JOIN trades t ON t.id = r.trade_id JOIN stocks s ON s.id = t.stock_id
        WHERE (r.user_id = ? AND t.user_id = ?) OR (r.user_id = ? AND t.user_id = ?)
        ORDER BY r.created_at DESC, r.id DESC LIMIT ?`)
      .all(me, other.id, other.id, me, limit)
      .map((row) => ({
        type: 'reaction',
        id: `r${row.id}`,
        mine: row.user_id === me,
        from: row.user_id === me ? { id: me, username: req.user.username } : { id: other.id, username: other.username },
        reaction: row.reaction,
        trade: { id: row.trade_id, side: row.side, shares: round(row.shares), symbol: row.symbol },
        createdAt: toIso(row.created_at),
        read: Boolean(row.read_at),
      }));
    // Timestamps are to the second; within the same second, reactions come first
    // (people usually react before they type), then messages in the order they were sent.
    const seq = (i) => Number(i.id.slice(1));
    const items = [...messages, ...reactions]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.type === b.type ? seq(a) - seq(b) : a.type === 'reaction' ? -1 : 1))
      .slice(-limit);
    res.json({ with: { id: other.id, username: other.username }, friend: areFriends(me, other.id), items });
  });

  // Mark one conversation as read (their messages to you and their reactions to your trades).
  // Body: { with: username }
  r.post('/messages/read', (req, res) => {
    const me = req.user.id;
    const other = typeof req.body?.with === 'string' ? findUser.get(req.body.with) : null;
    if (!other) throw new HttpError(404, 'No user with that username');
    db.prepare("UPDATE messages SET read_at = datetime('now') WHERE from_user_id = ? AND to_user_id = ? AND read_at IS NULL").run(other.id, me);
    db.prepare(`UPDATE reactions SET read_at = datetime('now')
      WHERE user_id = ? AND read_at IS NULL AND trade_id IN (SELECT id FROM trades WHERE user_id = ?)`).run(other.id, me);
    res.json({ ok: true });
  });

  // ---------- inbox: reactions to your trades + messages to you ----------

  // Newest first, with an unread count. ?limit=30
  r.get('/social/inbox', (req, res) => {
    const me = req.user.id;
    const limit = limitFrom(req.query.limit, 30, 100);
    const reactions = db
      .prepare(`
        SELECT r.id, r.reaction, r.created_at, r.read_at, u.id AS from_id, u.username AS from_username,
               t.id AS trade_id, t.side, t.shares, s.symbol
        FROM reactions r
        JOIN trades t ON t.id = r.trade_id
        JOIN users u  ON u.id = r.user_id
        JOIN stocks s ON s.id = t.stock_id
        WHERE t.user_id = ?
        ORDER BY r.created_at DESC, r.id DESC LIMIT ?`)
      .all(me, limit)
      .map((row) => ({
        type: 'reaction',
        id: `r${row.id}`,
        from: { id: row.from_id, username: row.from_username },
        reaction: row.reaction,
        trade: { id: row.trade_id, symbol: row.symbol, side: row.side, shares: round(row.shares) },
        createdAt: toIso(row.created_at),
        read: Boolean(row.read_at),
      }));
    const messages = db
      .prepare('SELECT id FROM messages WHERE to_user_id = ? ORDER BY id DESC LIMIT ?')
      .all(me, limit)
      .map((row) => ({ type: 'message', ...publicMessage(db, row.id), id: `m${row.id}` }));
    const items = [...reactions, ...messages]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
    const unread =
      db.prepare('SELECT COUNT(*) AS n FROM reactions r JOIN trades t ON t.id = r.trade_id WHERE t.user_id = ? AND r.read_at IS NULL').get(me).n +
      db.prepare('SELECT COUNT(*) AS n FROM messages WHERE to_user_id = ? AND read_at IS NULL').get(me).n;
    res.json({ items, unread });
  });

  // Mark everything in your inbox as read.
  r.post('/social/inbox/read', (req, res) => {
    const me = req.user.id;
    db.prepare(`UPDATE reactions SET read_at = datetime('now')
      WHERE read_at IS NULL AND trade_id IN (SELECT id FROM trades WHERE user_id = ?)`).run(me);
    db.prepare("UPDATE messages SET read_at = datetime('now') WHERE read_at IS NULL AND to_user_id = ?").run(me);
    res.json({ ok: true });
  });

  // ---------- friends leaderboard ----------

  // You plus your friends, ranked by net worth, with buy/sell counts for fun titles.
  r.get('/friends/board', (req, res) => {
    const me = req.user.id;
    const ids = [me, ...friendIds(db, me)];
    const statsFor = db.prepare(`
      SELECT u.id, u.username, u.aura, COALESCE(u.starting_aura, ${config.startingAura}) AS starting_aura,
        COALESCE((SELECT SUM(h.shares * s.aura_reserve / s.share_reserve)
                  FROM holdings h JOIN stocks s ON s.id = h.stock_id WHERE h.user_id = u.id), 0) AS holdings_value,
        (SELECT COUNT(*) FROM trades WHERE user_id = u.id AND side = 'buy')  AS buys,
        (SELECT COUNT(*) FROM trades WHERE user_id = u.id AND side = 'sell') AS sells
      FROM users u WHERE u.id = ?`);
    const board = ids
      .map((id) => statsFor.get(id))
      .map((u) => {
        const netWorth = u.aura + u.holdings_value + shortValueOf(db, u.id);
        return {
          id: u.id,
          username: u.username,
          isMe: u.id === me,
          netWorth: round(netWorth, 2),
          pnl: round(netWorth - u.starting_aura, 2),
          pnlPercent: round(((netWorth - u.starting_aura) / u.starting_aura) * 100, 2),
          buys: u.buys,
          sells: u.sells,
        };
      })
      .sort((a, b) => b.netWorth - a.netWorth);
    res.json({ board });
  });

  // ---------- achievements ----------

  // Your badges, or a friend's. ?user=username (defaults to you)
  r.get('/achievements', (req, res) => {
    const me = req.user.id;
    let target = { id: me, username: req.user.username };
    if (typeof req.query.user === 'string' && req.query.user.toLowerCase() !== req.user.username.toLowerCase()) {
      target = findUser.get(req.query.user);
      if (!target) throw new HttpError(404, 'No user with that username');
      if (!areFriends(me, target.id)) throw new HttpError(403, 'You can only see friends’ achievements');
    }
    res.json({ username: target.username, achievements: computeAchievements(db, target.id) });
  });

  return r;
}

function friendIds(db, me) {
  return db
    .prepare(`SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS id
      FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`)
    .all(me, me, me)
    .map((row) => row.id);
}

// Each achievement: id, unlocked, unlockedAt (ISO or null) and an optional detail string.
// Worked out from trades, holdings, price history, reactions and friendships, so nothing extra is stored.
export const ACHIEVEMENT_IDS = [
  'first_trade', 'whale', 'bought_top', 'sold_bottom', 'down_bad',
  'paper_hands', 'diamond_hands', 'night_owl', 'grim_reaper', 'social_butterfly',
];

function computeAchievements(db, userId) {
  const trades = db
    .prepare(`SELECT t.id, t.side, t.shares, t.aura_amount, t.price_after, t.created_at, t.stock_id, s.symbol
      FROM trades t JOIN stocks s ON s.id = t.stock_id WHERE t.user_id = ? ORDER BY t.id`)
    .all(userId);
  const found = {}; // id -> { at, detail }
  const unlock = (id, at, detail = null) => {
    if (!found[id]) found[id] = { at, detail };
  };

  if (trades.length) unlock('first_trade', trades[0].created_at, `$${trades[0].symbol}`);

  const whale = trades.find((t) => t.aura_amount >= 5_000); // half a new player's starting aura in one go
  if (whale) unlock('whale', whale.created_at, `$${whale.symbol}`);

  // Bought the top / sold the bottom: an extreme price within a day either side, then a 10% move against you.
  const windowStats = db.prepare(`
    SELECT
      (SELECT MAX(price) FROM price_history WHERE stock_id = ? AND recorded_at BETWEEN datetime(?, '-1 day') AND datetime(?, '+1 day')) AS hi,
      (SELECT MIN(price) FROM price_history WHERE stock_id = ? AND recorded_at BETWEEN datetime(?, '-1 day') AND datetime(?, '+1 day')) AS lo,
      (SELECT MIN(price) FROM price_history WHERE stock_id = ? AND recorded_at > ? AND recorded_at <= datetime(?, '+1 day')) AS later_lo,
      (SELECT MAX(price) FROM price_history WHERE stock_id = ? AND recorded_at > ? AND recorded_at <= datetime(?, '+1 day')) AS later_hi`);
  for (const t of trades) {
    if (found.bought_top && found.sold_bottom) break;
    const w = windowStats.get(t.stock_id, t.created_at, t.created_at, t.stock_id, t.created_at, t.created_at,
      t.stock_id, t.created_at, t.created_at, t.stock_id, t.created_at, t.created_at);
    if (t.side === 'buy' && w.hi != null && w.hi <= t.price_after * 1.03 && w.later_lo != null && w.later_lo <= t.price_after * 0.9) {
      unlock('bought_top', t.created_at, `$${t.symbol}`);
    }
    if (t.side === 'sell' && w.lo != null && w.lo >= t.price_after * 0.97 && w.later_hi != null && w.later_hi >= t.price_after * 1.1) {
      unlock('sold_bottom', t.created_at, `$${t.symbol}`);
    }
  }

  // Down 90% and still holding.
  const holdings = db
    .prepare(`SELECT h.shares, h.cost_basis, h.updated_at, s.symbol, s.aura_reserve / s.share_reserve AS price
      FROM holdings h JOIN stocks s ON s.id = h.stock_id WHERE h.user_id = ? AND h.shares > 0`)
    .all(userId);
  const downBad = holdings.find((h) => h.price <= 0.1 * (h.cost_basis / h.shares));
  if (downBad) unlock('down_bad', null, `$${downBad.symbol}`);

  // Diamond hands: a holding you haven't touched for a day or more.
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString().replace('T', ' ').slice(0, 19);
  const diamond = holdings.find((h) => h.updated_at <= dayAgo);
  if (diamond) unlock('diamond_hands', null, `$${diamond.symbol}`);

  // Paper hands: sold within 5 minutes of buying the same stock.
  const lastBuy = {};
  for (const t of trades) {
    if (t.side === 'buy') lastBuy[t.stock_id] = t.created_at;
    else if (lastBuy[t.stock_id] && Date.parse(t.created_at + 'Z') - Date.parse(lastBuy[t.stock_id] + 'Z') <= 5 * 60_000) {
      unlock('paper_hands', t.created_at, `$${t.symbol}`);
    }
  }

  // Night owl: a trade between 3 and 4am UK winter time (UTC).
  const owl = trades.find((t) => t.created_at.slice(11, 13) === '03');
  if (owl) unlock('night_owl', owl.created_at, `$${owl.symbol}`);

  // Grim reaper: gave five RIP reactions.
  const rips = db.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS at FROM reactions WHERE user_id = ? AND reaction = 'skull'").get(userId);
  if (rips.n >= 5) unlock('grim_reaper', rips.at, `${rips.n} RIPs`);

  const friends = friendIds(db, userId).length;
  if (friends >= 3) unlock('social_butterfly', null, `${friends} friends`);

  return ACHIEVEMENT_IDS.map((id) => ({
    id,
    unlocked: Boolean(found[id]),
    unlockedAt: found[id]?.at ? toIso(found[id].at) : null,
    detail: found[id]?.detail ?? null,
  }));
}

function publicMessage(db, id) {
  const m = db
    .prepare(`
      SELECT m.id, m.body, m.created_at, m.read_at, m.trade_id,
             f.id AS from_id, f.username AS from_username, t.id AS to_id, t.username AS to_username,
             tr.side, tr.shares, s.symbol
      FROM messages m
      JOIN users f ON f.id = m.from_user_id
      JOIN users t ON t.id = m.to_user_id
      LEFT JOIN trades tr ON tr.id = m.trade_id
      LEFT JOIN stocks s  ON s.id = tr.stock_id
      WHERE m.id = ?`)
    .get(id);
  return {
    id: m.id,
    from: { id: m.from_id, username: m.from_username },
    to: { id: m.to_id, username: m.to_username },
    body: m.body,
    trade: m.trade_id ? { id: m.trade_id, symbol: m.symbol, side: m.side, shares: round(m.shares) } : null,
    createdAt: m.created_at.replace(' ', 'T') + 'Z',
    read: Boolean(m.read_at),
  };
}
