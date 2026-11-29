// A user's net worth over time, for charts.
//
// Rebuilt from the trade log and price history: start from the user's position at the beginning
// of the range (today's balance and shares with every later trade undone), then step forward,
// replaying trades and valuing shares at what they would have sold for at each moment. Pools are
// rebuilt from the price at the time with today's k, the same way the leaderboard does it, and
// the last point is today's exact net worth, so the chart always ends where the header does.
import { config } from './config.js';
import { liquidationValue, spotPrice } from './amm.js';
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

// What the last 24 hours did to a user's money ("today" on the portfolio cards and the trader card).
// Trade-aware, so buying or selling isn't counted as a gain: for each stock, the value now is compared
// with the shares held 24h ago (at the price then) plus the aura put in since (buys minus sells).
//   holdings: change in "holdings if sold" (sell values, fee and slippage included)
//   worth:    change in net worth at market prices (liquid aura + holdings at their price + shorts).
//             Holdings count at market price here; shorts and any rewards come from the 24h net
//             worth history, which the chart uses too.
// Each has { abs, pct }, pct relative to the value 24h ago plus what was put in.
export function dayChange(db, userId) {
  const user = db.prepare('SELECT created_at FROM users WHERE id = ?').get(userId);
  if (!user) return null;
  const now = Date.now();
  const start = Math.min(now - 1000, Math.max(now - RANGES['24h'], toMs(user.created_at)));
  const held = new Map(
    db.prepare('SELECT stock_id, shares FROM holdings WHERE user_id = ? AND shares > 0').all(userId).map((h) => [h.stock_id, h.shares]),
  );
  // Net shares bought and net aura spent per stock since then.
  const flows = new Map();
  for (const t of db
    .prepare(`SELECT stock_id, SUM(CASE WHEN side = 'buy' THEN shares ELSE -shares END) AS shares,
                     SUM(CASE WHEN side = 'buy' THEN aura_amount ELSE -aura_amount END) AS aura
              FROM trades WHERE user_id = ? AND created_at >= ? GROUP BY stock_id`)
    .all(userId, toSql(start).slice(0, 19))) {
    flows.set(t.stock_id, t);
  }
  const prices = priceIndex(db);
  const getStock = db.prepare('SELECT id, starting_price, aura_reserve, share_reserve FROM stocks WHERE id = ?');
  const sum = { sellNow: 0, sellThen: 0, marketNow: 0, marketThen: 0 };
  for (const id of new Set([...held.keys(), ...flows.keys()])) {
    const s = getStock.get(id);
    const sharesNow = held.get(id) ?? 0;
    const flow = flows.get(id) ?? { shares: 0, aura: 0 };
    const sharesThen = Math.max(0, sharesNow - flow.shares);
    // Pool then: today's k at the price then, as the leaderboard and the chart do it.
    const k = s.aura_reserve * s.share_reserve;
    const priceThen = prices.priceAt(id, start - 1, s.starting_price);
    const poolThen = { aura_reserve: Math.sqrt(k * priceThen), share_reserve: Math.sqrt(k / priceThen) };
    if (sharesNow > 1e-9) {
      sum.sellNow += liquidationValue(s, sharesNow, config.tradeFee);
      sum.marketNow += spotPrice(s) * sharesNow;
    }
    sum.sellThen += (sharesThen > 1e-9 ? liquidationValue(poolThen, sharesThen, config.tradeFee) : 0) + flow.aura;
    sum.marketThen += sharesThen * priceThen + flow.aura;
  }
  const history = netWorthHistory(db, userId, '24h');
  const worthChange = history.length > 1 ? history.at(-1).value - history[0].value : 0;
  const other = worthChange - (sum.sellNow - sum.sellThen); // shorts, rewards: everything but holdings
  const holdingsAbs = sum.sellNow - sum.sellThen;
  const worthAbs = sum.marketNow - sum.marketThen + other;
  const worthThen = (history[0]?.value ?? 0) - sum.sellThen + sum.marketThen; // net worth then, holdings at market price
  const pct = (abs, base) => (base > 0 ? (abs / base) * 100 : 0);
  return {
    holdings: { abs: total(holdingsAbs), pct: total(pct(holdingsAbs, sum.sellThen)) },
    worth: { abs: total(worthAbs), pct: total(pct(worthAbs, worthThen)) },
  };
}
