// Meme Age: how trendy your holdings are right now.
//
// 1. Every stock gets a trendiness score from its 24h change, ranked against the whole market:
//    the biggest riser scores 1, the biggest faller 0 (ties share the average rank).
//    The 24h change uses the same reference as the stock list: the last price over a day ago,
//    or the listing price for stocks younger than a day.
// 2. Your alignment = the value-weighted average trendiness of what you hold (0-1).
// 3. Age = 16 + 84 × (1 − alignment): perfectly aligned = 16 years, the opposite = 100 years.
//    It's just for fun: it doesn't change any rewards. No holdings = no age.

export const MIN_AGE = 16;
export const MAX_AGE = 100;

export function ageForAlignment(alignment) {
  return Math.round(MIN_AGE + (MAX_AGE - MIN_AGE) * (1 - alignment));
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
  const stocks = db.prepare('SELECT id, symbol, name, aura_reserve, share_reserve FROM stocks').all();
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
  const byId = new Map(trend.map((t) => [t.id, t]));
  const holdings = db.prepare('SELECT stock_id, shares FROM holdings WHERE user_id = ? AND shares > 0').all(userId);
  const parts = holdings
    .map((h) => {
      const t = byId.get(h.stock_id);
      return t ? { symbol: t.symbol, name: t.name, value: t.price * h.shares, trend: t.trend, changePercent24h: t.change } : null;
    })
    .filter(Boolean);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const topRisers = [...trend]
    .sort((a, b) => b.change - a.change)
    .slice(0, 5)
    .map((t) => ({ symbol: t.symbol, name: t.name, changePercent24h: round2(t.change), trend: round2(t.trend) }));

  if (!total) return { years: null, alignment: null, holdings: [], topRisers };

  const alignment = parts.reduce((s, p) => s + (p.value / total) * p.trend, 0);
  const years = ageForAlignment(alignment);
  return {
    years,
    alignment: round2(alignment),
    holdings: parts
      .map((p) => ({ symbol: p.symbol, name: p.name, weight: round2(p.value / total), trend: round2(p.trend), changePercent24h: round2(p.changePercent24h) }))
      .sort((a, b) => b.weight - a.weight),
    topRisers,
  };
}

const round2 = (n) => Math.round(n * 100) / 100;
