// Leaderboard stats for every user, computed in one pass and cached briefly.
//
// Net worth now  = liquid aura + what selling each position now would pay (fee and slippage
//                  included), so pumping a pool you own doesn't count as a gain.
// Net worth at T = the same, with every trade since T undone (aura and shares put back)
//                  and the shares sold into each pool as it stood at T.
// Users who joined after T are compared with the starting aura they joined with.
import { config } from './config.js';
import { liquidationValue, round } from './amm.js';

const PERIODS = { '24h': 1, '7d': 7 };
const CACHE_MS = 10_000;
// Best pick only counts positions bought for at least this much aura, so a 5-aura punt can't win.
const MIN_PICK = 1000;

export const SORTS = {
  netWorth: (u) => u.netWorth,
  change24h: (u) => u.change24h,
  change7d: (u) => u.change7d,
  returnPct: (u) => u.returnPct,
  trades: (u) => u.trades,
  volume: (u) => u.volume,
  bestPick: (u) => u.bestPick?.gainPct ?? -Infinity,
};

export function leaderboardStats(db) {
  const users = db.prepare(`SELECT id, username, aura, COALESCE(starting_aura, ${config.startingAura}) AS starting_aura, is_bot, created_at FROM users`).all();
  const stocks = db.prepare('SELECT id, symbol, starting_price, aura_reserve, share_reserve FROM stocks').all();
  const stockById = new Map(stocks.map((s) => [s.id, s]));
  const symbolOf = new Map(stocks.map((s) => [s.id, s.symbol]));

  const byUser = new Map(
    users.map((u) => [u.id, { u, holdings: [], trades: 0, volume: 0, holdingsValue: 0, best: null }]),
  );

  for (const h of db.prepare('SELECT user_id, stock_id, shares, entry_basis FROM holdings WHERE shares > 0').iterate()) {
    const e = byUser.get(h.user_id);
    if (!e) continue;
    const value = liquidationValue(stockById.get(h.stock_id), h.shares, config.tradeFee);
    e.holdings.push(h);
    e.holdingsValue += value;
    // Best pick: the open position with the biggest % gain since it was bought.
    if (h.entry_basis >= MIN_PICK) {
      const gainPct = ((value - h.entry_basis) / h.entry_basis) * 100;
      if (!e.best || gainPct > e.best.gainPct) {
        e.best = { symbol: symbolOf.get(h.stock_id), gainPct, profit: value - h.entry_basis };
      }
    }
  }

  // One pass over the trade log: totals, plus the net effect of trades inside each period.
  const since = {};
  for (const [period, days] of Object.entries(PERIODS)) {
    since[period] = db.prepare(`SELECT datetime('now', ?) AS t`).get(`-${days} days`).t;
  }
  const periodCols = Object.keys(PERIODS)
    .map((p, i) => `
        SUM(CASE WHEN created_at > $s${i} THEN (CASE WHEN side = 'buy' THEN shares ELSE -shares END) ELSE 0 END) AS shares_${i},
        SUM(CASE WHEN created_at > $s${i} THEN (CASE WHEN side = 'buy' THEN -aura_amount ELSE aura_amount END) ELSE 0 END) AS aura_${i}`)
    .join(',');
  const params = Object.fromEntries(Object.keys(PERIODS).map((p, i) => [`s${i}`, since[p]]));
  const deltas = Object.fromEntries(Object.keys(PERIODS).map((p) => [p, new Map()]));
  const tradeRows = db
    .prepare(`SELECT user_id, stock_id, COUNT(*) AS n, SUM(aura_amount) AS vol,${periodCols}
      FROM trades GROUP BY user_id, stock_id`)
    .iterate(params);
  for (const t of tradeRows) {
    const e = byUser.get(t.user_id);
    if (!e) continue;
    e.trades += t.n;
    e.volume += t.vol;
    Object.keys(PERIODS).forEach((p, i) => {
      if (!t[`shares_${i}`] && !t[`aura_${i}`]) return;
      const d = deltas[p].get(t.user_id) ?? { aura: 0, shares: new Map() };
      d.aura += t[`aura_${i}`];
      d.shares.set(t.stock_id, t[`shares_${i}`]);
      deltas[p].set(t.user_id, d);
    });
  }

  const past = {};
  for (const p of Object.keys(PERIODS)) past[p] = worthAt(db, byUser, stocks, since[p], deltas[p]);

  return users.map((u) => {
    const e = byUser.get(u.id);
    const netWorth = u.aura + e.holdingsValue;
    const change = (period) => {
      const then = past[period].get(u.id);
      return { abs: netWorth - then, pct: then > 0 ? ((netWorth - then) / then) * 100 : 0 };
    };
    const d = change('24h');
    const w = change('7d');
    return {
      id: u.id,
      username: u.username,
      isBot: !!u.is_bot,
      aura: round(u.aura, 2),
      holdingsValue: round(e.holdingsValue, 2),
      netWorth: round(netWorth, 2),
      change24h: round(d.abs, 2),
      change24hPct: round(d.pct, 2),
      change7d: round(w.abs, 2),
      change7dPct: round(w.pct, 2),
      returnPct: round(((netWorth - u.starting_aura) / u.starting_aura) * 100, 2),
      trades: e.trades,
      volume: round(e.volume, 2),
      positions: e.holdings.length,
      bestPick: e.best && { symbol: e.best.symbol, gainPct: round(e.best.gainPct, 2), profit: round(e.best.profit, 2) },
      joinedAt: u.created_at,
    };
  });
}

// Map of user id -> net worth at `since`, given each user's net trades after it.
function worthAt(db, byUser, stocks, since, delta) {
  // Pool price at `since`: the last recorded price before then, or the listing price.
  const lastBefore = db.prepare(
    'SELECT price FROM price_history WHERE stock_id = ? AND recorded_at <= ? ORDER BY recorded_at DESC, id DESC LIMIT 1',
  );
  // Pool then: same k as now (fees grow it only slightly), at that price.
  const poolThen = new Map(
    stocks.map((s) => {
      const price = lastBefore.get(s.id, since)?.price ?? s.starting_price;
      const k = s.aura_reserve * s.share_reserve;
      return [s.id, { aura_reserve: Math.sqrt(k * price), share_reserve: Math.sqrt(k / price) }];
    }),
  );

  const out = new Map();
  for (const [id, e] of byUser) {
    if (e.u.created_at > since) {
      out.set(id, e.u.starting_aura);
      continue;
    }
    const d = delta.get(id);
    let worth = e.u.aura - (d?.aura ?? 0);
    const sharesThen = new Map(e.holdings.map((h) => [h.stock_id, h.shares]));
    for (const [stockId, bought] of d?.shares ?? []) sharesThen.set(stockId, (sharesThen.get(stockId) ?? 0) - bought);
    for (const [stockId, shares] of sharesThen) if (shares > 1e-9) worth += liquidationValue(poolThen.get(stockId), shares, config.tradeFee);
    out.set(id, worth);
  }
  return out;
}

// Stats are the same for every request for a few seconds, so share them.
export function cachedLeaderboard(db) {
  let cache = null;
  return () => {
    if (!cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), rows: leaderboardStats(db) };
    return cache.rows;
  };
}
