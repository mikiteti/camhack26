// Meme Age: how good a trader you are, as an age. Good traders are young, bad ones are boomers.
//
// 1. Your trading return = (aura from sells + what your holdings would sell for now − aura spent
//    on buys) ÷ aura spent on buys. Holdings count at their liquidation value (fee and slippage
//    included), so buying a stock never makes you look better on its own. Daily rewards don't count.
// 2. Age = 58 − 4.2 × return%, clamped to 16–100: +10% or better is 16, break-even is 58,
//    −10% or worse is 100.
// 3. No trades = no age. It's just for fun: it doesn't change any rewards.
// The card also lists today's biggest risers (24h change, ranked across the market) as tips.

import { config } from './config.js';
import { liquidationValue } from './amm.js';
import { retiredPlaceholders, retiredSymbols } from './retiredStocks.js';

export const MIN_AGE = 16;
export const MAX_AGE = 100;

const MID_AGE = (MIN_AGE + MAX_AGE) / 2; // break-even
const FULL_SCALE_PCT = 10; // a return of ±10% reaches either end

export function ageForReturn(returnPct) {
  const years = MID_AGE - (returnPct / FULL_SCALE_PCT) * (MAX_AGE - MID_AGE);
  return Math.round(Math.min(MAX_AGE, Math.max(MIN_AGE, years)));
}

// The market trend only changes when a trade happens, so it's cached until price_history grows
// (or for 60 s, so stocks still age out of the 24h window).
const cache = new WeakMap(); // db -> { key, at, rows }
export function marketTrend(db) {
  const key = db.prepare('SELECT MAX(id) AS id FROM price_history').get().id;
  const hit = cache.get(db);
  if (hit && hit.key === key && Date.now() - hit.at < 60_000) return hit.rows;
  const rows = computeTrend(db);
  cache.set(db, { key, at: Date.now(), rows });
  return rows;
}

// 24h change % for every stock, then its percentile among all stocks.
function computeTrend(db) {
  const stocks = db.prepare(`
    SELECT id, symbol, name, aura_reserve, share_reserve FROM stocks WHERE symbol NOT IN (${retiredPlaceholders})
  `).all(...retiredSymbols);
  const dayAgo = db.prepare(`SELECT price FROM price_history WHERE stock_id = ? AND recorded_at <= datetime('now', '-1 days')
    ORDER BY recorded_at DESC LIMIT 1`);
  const first = db.prepare('SELECT price FROM price_history WHERE stock_id = ? ORDER BY recorded_at ASC LIMIT 1');
  const rows = stocks.map((s) => {
    const price = s.aura_reserve / s.share_reserve;
    const ref = (dayAgo.get(s.id) ?? first.get(s.id))?.price ?? price;
    return { id: s.id, symbol: s.symbol, name: s.name, price, change: ref ? ((price - ref) / ref) * 100 : 0 };
  });
  const n = rows.length;
  const sorted = rows.map((r) => r.change).sort((a, b) => a - b);
  for (const r of rows) {
    if (n <= 1) {
      r.trend = 1;
      continue;
    }
    // average rank of equal values, scaled to 0..1
    const lo = sorted.findIndex((c) => c === r.change);
    let hi = lo;
    while (hi + 1 < n && sorted[hi + 1] === r.change) hi++;
    r.trend = (lo + hi) / 2 / (n - 1);
  }
  return rows;
}

// Age details for one user.
export function memeAge(db, userId, trend = marketTrend(db)) {
  const topRisers = [...trend]
    .sort((a, b) => b.change - a.change)
    .slice(0, 5)
    .map((t) => ({ symbol: t.symbol, name: t.name, changePercent24h: round2(t.change), trend: round2(t.trend) }));

  const flow = db
    .prepare(`SELECT COALESCE(SUM(CASE WHEN side = 'buy' THEN aura_amount END), 0) AS bought,
                     COALESCE(SUM(CASE WHEN side = 'sell' THEN aura_amount END), 0) AS sold
              FROM trades WHERE user_id = ?`)
    .get(userId);
  const rows = db
    .prepare(`SELECT h.shares, h.cost_basis, s.symbol, s.name, s.aura_reserve, s.share_reserve
              FROM holdings h JOIN stocks s ON s.id = h.stock_id WHERE h.user_id = ? AND h.shares > 0`)
    .all(userId);
  const parts = rows.map((h) => {
    const value = liquidationValue(h, h.shares, config.tradeFee);
    return { symbol: h.symbol, name: h.name, value, gainPct: h.cost_basis ? ((value - h.cost_basis) / h.cost_basis) * 100 : 0 };
  });
  const held = parts.reduce((s, p) => s + p.value, 0);

  if (!flow.bought) return { years: null, returnPct: null, pnl: null, holdings: [], topRisers };

  const pnl = flow.sold + held - flow.bought;
  const returnPct = (pnl / flow.bought) * 100;
  return {
    years: ageForReturn(returnPct),
    returnPct: round2(returnPct),
    pnl: round2(pnl),
    holdings: parts
      .map((p) => ({ symbol: p.symbol, name: p.name, weight: held ? round2(p.value / held) : 0, gainPct: round2(p.gainPct) }))
      .sort((a, b) => b.weight - a.weight),
    topRisers,
  };
}

const round2 = (n) => Math.round(n * 100) / 100;
