import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { liquidationValue, round, spotPrice } from '../amm.js';
import { config } from '../config.js';
import { cachedLeaderboard, SORTS } from '../leaderboard.js';

export function portfolioRoutes(db) {
  const r = Router();

  // The logged-in user's aura, holdings and total value.
  r.get('/portfolio', requireAuth, (req, res) => {
    const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
    const rows = db
      .prepare(`
        SELECT h.shares, h.cost_basis, h.entry_basis, s.symbol, s.name, s.aura_reserve, s.share_reserve
        FROM holdings h JOIN stocks s ON s.id = h.stock_id
        WHERE h.user_id = ? ORDER BY s.symbol`)
      .all(req.user.id);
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
    // Net worth counts holdings at what they'd actually sell for.
    const holdingsValue = holdings.reduce((sum, h) => sum + h.sellValue, 0);
    res.json({
      aura: round(aura, 2),
      holdingsValue: round(holdingsValue, 2),
      netWorth: round(aura + holdingsValue, 2),
      holdings,
    });
  });

  // The logged-in user's recent trades. ?limit=50
  r.get('/trades', requireAuth, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const trades = db
      .prepare(`
        SELECT t.id, s.symbol, t.side, t.shares, t.aura_amount, t.price_per_share, t.price_after, t.created_at
        FROM trades t JOIN stocks s ON s.id = t.stock_id
        WHERE t.user_id = ? ORDER BY t.id DESC LIMIT ?`)
      .all(req.user.id, limit);
    res.json({ trades });
  });

  // Everyone ranked by a chosen metric. See docs/API.md for the parameters.
  //   ?sort=netWorth|change24h|change7d|returnPct|trades|volume|bestPick  &order=desc|asc
  //   &bots=0|1 (default 0: simulated traders are hidden)  &limit=50 (max 200)  &offset=0
  const stats = cachedLeaderboard(db);
  r.get('/leaderboard', (req, res) => {
    const sort = String(req.query.sort ?? 'netWorth');
    if (!SORTS[sort]) return res.status(400).json({ error: `sort must be one of ${Object.keys(SORTS).join(', ')}` });
    const asc = req.query.order === 'asc';
    const bots = req.query.bots === '1' || req.query.bots === 'true';
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const key = SORTS[sort];
    const ranked = stats()
      .filter((u) => bots || !u.isBot)
      .sort((a, b) => (asc ? key(a) - key(b) : key(b) - key(a)) || b.netWorth - a.netWorth || a.id - b.id)
      .map(({ id, ...u }, i) => ({ rank: i + 1, ...u, isMe: id === req.user?.id }));
    res.json({
      sort,
      order: asc ? 'asc' : 'desc',
      bots,
      total: ranked.length,
      leaderboard: ranked.slice(offset, offset + limit),
      // Your own row, so the page can show where you stand even off the first page.
      me: ranked.find((u) => u.isMe) ?? null,
    });
  });

  return r;
}
