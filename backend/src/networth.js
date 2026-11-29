// A user's net worth over time, for charts.
//
// Rebuilt from the trade log and price history: start from the user's position at the beginning
// of the range (today's balance and shares with every later trade undone), then step forward,
// replaying trades and valuing shares at what they would have sold for at each moment. Pools are
// rebuilt from the price at the time with today's k, the same way the leaderboard does it, and
// the last point is today's exact net worth, so the chart always ends where the header does.
import { config } from './config.js';
import { liquidationValue } from './amm.js';
import { priceIndex } from './prices.js';
import { replayShortEvent, shortEquity, shortEvents } from './shorts.js';

export const RANGES = { '1h': 3_600_000, '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, all: null };
const SAMPLES = 120;

const toMs = (sqliteTime) => Date.parse(sqliteTime.replace(' ', 'T') + 'Z');
const toSql = (ms) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');

export function netWorthHistory(db, userId, range = '24h') {
  const user = db.prepare('SELECT aura, created_at FROM users WHERE id = ?').get(userId);
  if (!user) return null;
  const now = Date.now();
  const joined = toMs(user.created_at);
  const start = Math.min(now - 1000, RANGES[range] ? Math.max(now - RANGES[range], joined) : joined);
  const startSql = toSql(start);

  const holdings = db.prepare('SELECT stock_id, shares FROM holdings WHERE user_id = ? AND shares > 0').all(userId);
  const trades = db
    .prepare(`SELECT stock_id, side, shares, aura_amount, created_at FROM trades
      WHERE user_id = ? AND created_at >= ? ORDER BY created_at, id`)
    .all(userId, startSql.slice(0, 19));
  const shortTrades = shortEvents(db, start - 1, userId);
  const shortPositions = new Map();
  let si = 0;

  // Position at the start: undo every trade in the range.
  let aura = user.aura;
  const shares = new Map(holdings.map((h) => [h.stock_id, h.shares]));
  for (const t of trades) {
    const sign = t.side === 'buy' ? 1 : -1;
    aura += sign * t.aura_amount;
    shares.set(t.stock_id, (shares.get(t.stock_id) ?? 0) - sign * t.shares);
  }
  for (const t of shortTrades) if (t.created_at >= start) aura -= t.aura_delta;

  // Every stock the user held at some point in the range, priced from the in-memory index.
  const prices = priceIndex(db);
  const stockIds = new Set([...shares.keys(), ...trades.map((t) => t.stock_id), ...shortTrades.map((t) => t.stock_id)]);
  const stocks = new Map();
  const getStock = db.prepare('SELECT id, starting_price, aura_reserve, share_reserve FROM stocks WHERE id = ?');
  for (const id of stockIds) {
    const s = getStock.get(id);
    stocks.set(id, { k: s.aura_reserve * s.share_reserve, start: s.starting_price, price: s.starting_price, now: s });
  }

  const value = () => {
    let total = aura;
    for (const [id, n] of shares) {
      if (n <= 1e-9) continue;
      const s = stocks.get(id);
      const pool = { aura_reserve: Math.sqrt(s.k * s.price), share_reserve: Math.sqrt(s.k / s.price) };
      total += liquidationValue(pool, n, config.tradeFee);
    }
    for (const p of shortPositions.values()) {
      const s = stocks.get(p.stock_id);
      total += shortEquity({ aura_reserve: Math.sqrt(s.k * s.price), share_reserve: Math.sqrt(s.k / s.price) }, p);
    }
    return total;
  };

  const points = [];
  let ti = 0;
  for (let i = 0; i < SAMPLES; i++) {
    // The first point is just before the range (or before the user's first trade, if they joined since).
    const t = i === 0 ? start - 1 : start + ((now - start) * i) / SAMPLES;
    while (ti < trades.length && toMs(trades[ti].created_at) <= t) {
      const tr = trades[ti++];
      const sign = tr.side === 'buy' ? 1 : -1;
      aura -= sign * tr.aura_amount;
      shares.set(tr.stock_id, (shares.get(tr.stock_id) ?? 0) + sign * tr.shares);
    }
    while (si < shortTrades.length && shortTrades[si].created_at <= t) {
      const event = shortTrades[si++];
      if (event.created_at >= start) aura += event.aura_delta;
      replayShortEvent(shortPositions, event);
    }
    for (const [id, s] of stocks) s.price = prices.priceAt(id, t, s.start);
    points.push({ time: new Date(Math.max(t, start)).toISOString(), value: total(value()) });
  }

  // Now: exactly today's balance and pools.
  let current = user.aura;
  for (const h of holdings) current += liquidationValue(stocks.get(h.stock_id).now, h.shares, config.tradeFee);
  for (const p of db.prepare("SELECT stock_id, shares, collateral, escrow FROM short_positions WHERE user_id = ? AND status = 'OPEN'").all(userId)) {
    current += shortEquity(stocks.get(p.stock_id).now, p);
  }
  points.push({ time: new Date(now).toISOString(), value: total(current) });
  return points;
}

const total = (n) => Math.round(n * 100) / 100;
