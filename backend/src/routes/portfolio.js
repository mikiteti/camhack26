import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { AmmError, liquidationValue, round, spotPrice } from '../amm.js';
import { closeShort, shortPositionsOf, shortValueOf } from '../shorts.js';
import { parseShares } from './stocks.js';
import { config } from '../config.js';
import { cachedLeaderboard, SORTS } from '../leaderboard.js';
import { dayChange, netWorthHistory, RANGES } from '../networth.js';
import { memeAge } from '../memeAge.js';

export function portfolioRoutes(db) {
  const r = Router();

  // The logged-in user's aura, holdings and total value.
  r.get('/portfolio', requireAuth, (req, res) => res.json(portfolioOf(db, req.user.id, true)));

  // Watchlist: the memes this account starred, oldest first. Add and remove are idempotent and
  // both answer with the whole list.
  const watchlistOf = db.prepare(`
    SELECT s.symbol FROM watchlist w JOIN stocks s ON s.id = w.stock_id
    WHERE w.user_id = ? ORDER BY w.added_at, s.symbol`);
  const stockBySymbol = db.prepare('SELECT id FROM stocks WHERE symbol = ?');
  const addWatch = db.prepare('INSERT INTO watchlist (user_id, stock_id) VALUES (?, ?) ON CONFLICT DO NOTHING');
  const removeWatch = db.prepare('DELETE FROM watchlist WHERE user_id = ? AND stock_id = ?');
  const symbols = (userId) => ({ symbols: watchlistOf.all(userId).map((w) => w.symbol) });
  const watchStock = (req, res) => {
    const stock = stockBySymbol.get(String(req.params.symbol));
    if (!stock) res.status(404).json({ error: 'No stock with that symbol' });
    return stock;
  };
  r.get('/watchlist', requireAuth, (req, res) => res.json(symbols(req.user.id)));
  r.put('/watchlist/:symbol', requireAuth, (req, res) => {
    const stock = watchStock(req, res);
    if (!stock) return;
    addWatch.run(req.user.id, stock.id);
    res.json(symbols(req.user.id));
  });
  r.delete('/watchlist/:symbol', requireAuth, (req, res) => {
    const stock = watchStock(req, res);
    if (!stock) return;
    removeWatch.run(req.user.id, stock.id);
    res.json(symbols(req.user.id));
  });

  // Trader watchlist: the players and bots this account follows, oldest first. Same shape as the
  // meme watchlist: add and remove are idempotent and both answer with the whole list.
  const tradersWatched = db.prepare(`
    SELECT u.username FROM trader_watchlist w JOIN users u ON u.id = w.trader_id
    WHERE w.user_id = ? ORDER BY w.added_at, w.rowid`);
  const watchedIds = db.prepare('SELECT trader_id FROM trader_watchlist WHERE user_id = ?');
  const traderByName = db.prepare('SELECT id FROM users WHERE username = ?');
  const addTrader = db.prepare('INSERT INTO trader_watchlist (user_id, trader_id) VALUES (?, ?) ON CONFLICT DO NOTHING');
  const removeTrader = db.prepare('DELETE FROM trader_watchlist WHERE user_id = ? AND trader_id = ?');
  const usernames = (userId) => ({ usernames: tradersWatched.all(userId).map((w) => w.username) });
  const watchTrader = (req, res) => {
    const trader = traderByName.get(String(req.params.username));
    if (!trader) res.status(404).json({ error: 'No user with that name' });
    else if (trader.id === req.user.id) res.status(400).json({ error: 'You can’t watch yourself' });
    else return trader;
  };
  r.get('/trader-watchlist', requireAuth, (req, res) => res.json(usernames(req.user.id)));
  r.put('/trader-watchlist/:username', requireAuth, (req, res) => {
    const trader = watchTrader(req, res);
    if (!trader) return;
    addTrader.run(req.user.id, trader.id);
    res.json(usernames(req.user.id));
  });
  r.delete('/trader-watchlist/:username', requireAuth, (req, res) => {
    const trader = watchTrader(req, res);
    if (!trader) return;
    removeTrader.run(req.user.id, trader.id);
    res.json(usernames(req.user.id));
  });

  r.post('/shorts/:id/close', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const revision = req.body?.revision;
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(revision) || revision < 0) throw new AmmError('Invalid position or revision.');
    res.json(closeShort(db, id, req.user.id, parseShares(req.body?.shares), revision));
  });

  r.post('/shorts/:id/read-expiry', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) throw new AmmError('Invalid position.');
    db.prepare('UPDATE short_positions SET warning_read = 1 WHERE id = ? AND user_id = ? AND warned_at IS NOT NULL').run(id, req.user.id);
    res.json({ ok: true });
  });

  // The logged-in user's recent trades. ?limit=50
  r.get('/trades', requireAuth, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    res.json({ trades: tradesOf(db, req.user.id, limit) });
  });

  // Everyone ranked by a chosen metric. See docs/API.md for the parameters.
  //   ?sort=netWorth|change24h|change7d|returnPct|trades|volume|bestPick  &order=desc|asc
  //   &bots=0|1 (default 0: simulated traders are hidden)  &limit=50 (max 200)  &offset=0
  const stats = cachedLeaderboard(db);
  // Sorted lists are reused until the stats refresh, instead of sorting 2,000 rows per request.
  const sortedCache = new WeakMap(); // stats rows -> Map(key -> { rows, indexOf })
  const ranked = (sort, asc, bots) => {
    const rows = stats();
    let byKey = sortedCache.get(rows);
    if (!byKey) sortedCache.set(rows, (byKey = new Map()));
    const cacheKey = `${sort}:${asc}:${bots}`;
    let hit = byKey.get(cacheKey);
    if (!hit) {
      const key = SORTS[sort];
      const list = rows
        .filter((u) => bots || !u.isBot)
        .sort((a, b) => (asc ? key(a) - key(b) : key(b) - key(a)) || b.netWorth - a.netWorth || a.id - b.id);
      hit = { rows: list, indexOf: new Map(list.map((u, i) => [u.id, i])) };
      byKey.set(cacheKey, hit);
    }
    return hit;
  };
  const publicRow = ({ id, ...u }, i, meId) => ({ rank: i + 1, ...u, isMe: id === meId });

  r.get('/leaderboard', (req, res) => {
    const sort = String(req.query.sort ?? 'netWorth');
    if (!SORTS[sort]) return res.status(400).json({ error: `sort must be one of ${Object.keys(SORTS).join(', ')}` });
    const asc = req.query.order === 'asc';
    const bots = req.query.bots === '1' || req.query.bots === 'true';
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    // ?watching=1 shows only the traders on your watchlist. Watched bots show even with bots off,
    // ranked among everyone like on their profile; people keep the rank of the list you're viewing.
    const watching = req.query.watching === '1' || req.query.watching === 'true';
    const list = ranked(sort, asc, bots);
    const meId = req.user?.id;
    const myIndex = list.indexOf.get(meId);
    // ?q= finds traders by username or display name; they keep their real rank.
    const q = String(req.query.q ?? '').trim().toLowerCase().slice(0, 40);
    let source = list;
    let positions = list.rows.map((_, i) => i);
    if (watching) {
      const ids = new Set(meId ? watchedIds.all(meId).map((w) => w.trader_id) : []);
      source = ranked(sort, asc, true);
      positions = [...ids].map((id) => source.indexOf.get(id)).filter((i) => i != null).sort((a, b) => a - b);
    }
    if (q) {
      positions = positions.filter((i) => {
        const u = source.rows[i];
        return u.username.toLowerCase().includes(q) || (u.displayName ?? '').toLowerCase().includes(q);
      });
    }
    const rowAt = (i) => {
      const u = source.rows[i];
      if (source === list) return publicRow(u, i, meId);
      const own = u.isBot ? source : list;
      return publicRow(u, own.indexOf.get(u.id), meId);
    };
    res.json({
      sort,
      order: asc ? 'asc' : 'desc',
      bots,
      watching,
      q,
      total: positions.length,
      leaderboard: positions.slice(offset, offset + limit).map(rowAt),
      // Your own row, so the page can show where you stand even off the first page.
      me: myIndex == null ? null : publicRow(list.rows[myIndex], myIndex, meId),
    });
  });

  // Anyone's portfolio is public: stats, holdings and recent trades, like your own page.
  const findUser = db.prepare('SELECT id, username, display_name, bio, is_bot, created_at FROM users WHERE username = ?');
  const sideCounts = db.prepare(`
    SELECT SUM(side = 'buy') AS buys, SUM(side = 'sell') AS sells FROM trades WHERE user_id = ?`);
  r.get('/users/:username', (req, res) => {
    const u = findUser.get(String(req.params.username));
    if (!u) return res.status(404).json({ error: 'No user with that name' });
    // Rank by net worth among people (bots are ranked among everyone).
    const list = ranked('netWorth', false, !!u.is_bot);
    const i = list.indexOf.get(u.id) ?? -1;
    const { id, ...row } = list.rows[i] ?? {};
    const counts = sideCounts.get(u.id);
    res.json({
      user: { username: u.username, displayName: u.display_name, bio: u.bio, isBot: !!u.is_bot, isMe: u.id === req.user?.id, joinedAt: u.created_at },
      stats: { ...row, rank: i + 1, of: list.rows.length, buys: counts.buys ?? 0, sells: counts.sells ?? 0 },
      portfolio: portfolioOf(db, u.id),
      trades: tradesOf(db, u.id, 20),
    });
  });

  // What the last 24 hours did to anyone's net worth and holdings (see dayChange in networth.js).
  r.get('/users/:username/today', (req, res) => {
    const u = findUser.get(String(req.params.username));
    if (!u) return res.status(404).json({ error: 'No user with that name' });
    res.json({ username: u.username, ...dayChange(db, u.id) });
  });

  // Anyone's Meme Age (see memeAge.js), for the card on their portfolio. Public like the rest of it.
  r.get('/users/:username/age', (req, res) => {
    const u = findUser.get(String(req.params.username));
    if (!u) return res.status(404).json({ error: 'No user with that name' });
    res.json({ username: u.username, age: memeAge(db, u.id) });
  });

  const historyCache = new Map(); // `${userId}:${range}` -> { lastTrade, at, points }
  const lastTradeOf = db.prepare(`SELECT
    (SELECT COALESCE(MAX(id), 0) FROM trades WHERE user_id = ?) || ':' ||
    (SELECT COALESCE(MAX(t.id), 0) FROM short_positions p JOIN short_trades t ON t.position_id = p.id WHERE p.user_id = ?) AS id`);
  // Net worth over time, for charts. ?range=1h|24h|7d|30d|all (default 24h)
  r.get('/users/:username/networth', (req, res) => {
    const u = findUser.get(String(req.params.username));
    if (!u) return res.status(404).json({ error: 'No user with that name' });
    const range = String(req.query.range ?? '24h');
    if (!(range in RANGES)) return res.status(400).json({ error: `range must be one of ${Object.keys(RANGES).join(', ')}` });
    // Shared for 5 s per user and range, or until that user trades, so many viewers cost one replay.
    const cacheKey = `${u.id}:${range}`;
    const lastTrade = lastTradeOf.get(u.id, u.id).id;
    let hit = historyCache.get(cacheKey);
    if (!hit || hit.lastTrade !== lastTrade || Date.now() - hit.at > 5000) {
      if (historyCache.size > 5000) historyCache.clear();
      hit = { lastTrade, at: Date.now(), points: netWorthHistory(db, u.id, range) };
      historyCache.set(cacheKey, hit);
    }
    res.json({ username: u.username, range, points: hit.points });
  });

  return r;
}

// A user's aura, holdings and total value. Net worth counts holdings at what they'd actually sell for.
export function portfolioOf(db, userId, includeShorts = false) {
  const { aura, starting_aura } = db.prepare(`SELECT aura, COALESCE(starting_aura, ${config.startingAura}) AS starting_aura FROM users WHERE id = ?`).get(userId);
  const rows = db
    .prepare(`
      SELECT h.shares, h.cost_basis, h.entry_basis, s.symbol, s.name, s.aura_reserve, s.share_reserve
      FROM holdings h JOIN stocks s ON s.id = h.stock_id
      WHERE h.user_id = ? ORDER BY s.symbol`)
    .all(userId);
  const holdings = rows.map((h) => {
    const price = spotPrice(h);
    const value = price * h.shares;
    const sellValue = liquidationValue(h, h.shares, config.tradeFee);
    return {
      symbol: h.symbol,
      name: h.name,
      shares: round(h.shares),
      price: round(price),
      value: round(value, 2), // at the current price
      sellValue: round(sellValue, 2), // what selling it all now would pay, after fee and slippage
      // Gains are measured from the market price when you bought, so a stock that has gone
      // up since then shows green. Fees and slippage are reported separately.
      avgCost: round(h.entry_basis / h.shares),
      profit: round(value - h.entry_basis, 2),
      avgPaid: round(h.cost_basis / h.shares),
      feesPaid: round(h.cost_basis - h.entry_basis, 2),
    };
  });
  const holdingsValue = holdings.reduce((sum, h) => sum + h.sellValue, 0);
  const shorts = includeShorts ? shortPositionsOf(db, userId) : null;
  const shortValue = shorts ? shorts.reduce((sum, p) => sum + p.equity, 0) : shortValueOf(db, userId);
  // Anyone can see someone's open shorts on their profile, like their holdings (read-only).
  const openShorts = includeShorts
    ? null
    : shortPositionsOf(db, userId)
      .filter((p) => p.status === 'OPEN')
      .map(({ id, revision, expiryWarning, realised, closedAt, reason, ...p }) => p);
  return {
    aura: round(aura, 2),
    startingAura: starting_aura,
    listed: listedBy(db, userId),
    holdingsValue: round(holdingsValue, 2),
    shortValue: round(shortValue, 2),
    netWorth: round(aura + holdingsValue + shortValue, 2),
    holdings,
    ...(includeShorts ? { shorts } : { openShorts }),
  };
}

// Memes this user put on the platform, newest first, with how they've done since listing.
function listedBy(db, userId) {
  return db
    .prepare(`
      SELECT s.symbol, s.name, s.status, s.starting_price, s.aura_reserve, s.share_reserve, s.created_at,
        s.creator_locked_until, s.icon_hash IS NOT NULL AS has_icon,
        (SELECT COALESCE(SUM(h.shares), 0) FROM holdings h WHERE h.stock_id = s.id) AS held,
        (SELECT COALESCE(SUM(p.shares), 0) FROM short_positions p WHERE p.stock_id = s.id AND p.status = 'OPEN') AS shorted,
        (SELECT COUNT(*) FROM holdings h WHERE h.stock_id = s.id AND h.shares > 0) AS holders
      FROM stocks s WHERE s.creator_id = ? ORDER BY s.created_at DESC, s.id DESC`)
    .all(userId)
    .map((s) => {
      const price = spotPrice(s);
      const shares = s.share_reserve + s.held - s.shorted;
      return {
        symbol: s.symbol,
        name: s.name,
        listedAt: s.created_at.replace(' ', 'T') + 'Z',
        removed: s.status === 'delisted',
        iconUrl: s.has_icon ? `/api/stocks/${encodeURIComponent(s.symbol)}/icon` : null,
        listingPrice: round(s.starting_price),
        price: round(price),
        changeSinceListing: round(((price - s.starting_price) / s.starting_price) * 100, 2),
        marketCap: round(price * shares, 2),
        holders: s.holders,
        creatorLockedUntil: s.creator_locked_until ?? null,
      };
    });
}

function tradesOf(db, userId, limit) {
  return db
    .prepare(`
      SELECT t.id, s.symbol, t.side, t.shares, t.aura_amount, t.price_per_share, t.price_after, t.created_at
      FROM trades t JOIN stocks s ON s.id = t.stock_id
      WHERE t.user_id = ? ORDER BY t.id DESC LIMIT ?`)
    .all(userId, limit);
}
