import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { round } from '../amm.js';

export function portfolioRoutes(db) {
  const r = Router();

  // The logged-in user's aura, holdings and total value.
  r.get('/portfolio', requireAuth, (req, res) => {
    const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
    const rows = db
      .prepare(`
        SELECT h.shares, h.cost_basis, s.symbol, s.name,
          decayed_price(s.aura_reserve / s.share_reserve, s.starting_price, s.activity_at, ?) AS price
        FROM holdings h JOIN stocks_with_activity s ON s.id = h.stock_id
        WHERE h.user_id = ? ORDER BY s.symbol`)
      .all(Date.now(), req.user.id);
    const holdings = rows.map((h) => {
      const { price } = h;
      const value = price * h.shares;
      return {
        symbol: h.symbol,
        name: h.name,
        shares: round(h.shares),
        price: round(price),
        value: round(value, 2),
        avgCost: round(h.cost_basis / h.shares),
        profit: round(value - h.cost_basis, 2),
      };
    });
    const holdingsValue = holdings.reduce((sum, h) => sum + h.value, 0);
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

  // Everyone ranked by net worth (aura + value of their shares at current prices).
  r.get('/leaderboard', (_req, res) => {
    const rows = db
      .prepare(`
        SELECT u.username, u.aura,
          COALESCE(SUM(ROUND(h.shares * p.price, 2)), 0) AS holdings_value
        FROM users u
        LEFT JOIN holdings h ON h.user_id = u.id
        LEFT JOIN (
          SELECT id, decayed_price(aura_reserve / share_reserve, starting_price, activity_at, ?) AS price
          FROM stocks_with_activity
        ) p ON p.id = h.stock_id
        GROUP BY u.id
        ORDER BY (u.aura + holdings_value) DESC
        LIMIT 50`)
      .all(Date.now());
    res.json({
      leaderboard: rows.map((r, i) => ({
        rank: i + 1,
        username: r.username,
        aura: round(r.aura, 2),
        netWorth: round(r.aura + r.holdings_value, 2),
      })),
    });
  });

  return r;
}
