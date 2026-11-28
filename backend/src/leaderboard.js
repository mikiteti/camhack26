// Leaderboard stats for every user, kept up to date incrementally and cached briefly.
//
// Net worth now  = liquid aura + what selling each position now would pay (fee and slippage
//                  included), so pumping a pool you own doesn't count as a gain.
// Net worth at T = the same, with every trade since T undone (aura and shares put back)
//                  and the shares sold into each pool as it stood at T.
// Users who joined after T are compared with the starting aura they joined with.
import { config } from './config.js';
import { round } from './amm.js';

const PERIODS = { '24h': 1, '7d': 7 };
const CACHE_MS = 5_000;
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

// The trade log only grows, so the expensive parts are kept between calls and topped up with
// just the new trades: per-user trade totals, every open position, and the trades of the last
// 7 days (for the 24h/7d changes). A full rebuild happens on the first call, if the log ever
// shrinks (a simulation reset), and every few minutes as a safety net.
const REBUILD_MS = 5 * 60_000;
const WINDOW_MS = Math.max(...Object.values(PERIODS)) * 86_400_000;
const states = new WeakMap(); // db -> state
const toMs = (sqliteTime) => Date.parse(sqliteTime.replace(' ', 'T') + 'Z');

function tradeState(db, fresh = false) {
  const { maxId } = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM trades').get();
  let st = states.get(db);
  if (fresh || !st || maxId < st.lastId || Date.now() - st.builtAt > REBUILD_MS) {
    st = { lastId: 0, builtAt: Date.now(), totals: new Map(), holdings: new Map(), window: [] };
    for (const t of db.prepare('SELECT user_id, COUNT(*) AS n, SUM(aura_amount) AS vol FROM trades GROUP BY user_id').iterate()) {
      st.totals.set(t.user_id, { trades: t.n, volume: t.vol });
    }
    for (const h of db.prepare('SELECT user_id, stock_id, shares, entry_basis FROM holdings WHERE shares > 0').iterate()) {
      if (!st.holdings.has(h.user_id)) st.holdings.set(h.user_id, []);
      st.holdings.get(h.user_id).push(h);
    }
    const from = new Date(Date.now() - WINDOW_MS).toISOString().slice(0, 19).replace('T', ' ');
    st.window = db
      .prepare('SELECT user_id, stock_id, side, shares, aura_amount, created_at FROM trades WHERE created_at > ? ORDER BY id')
      .all(from)
      .map(windowRow);
    st.lastId = maxId;
    states.set(db, st);
    return st;
  }
  if (maxId > st.lastId) {
    const fresh = db
      .prepare('SELECT user_id, stock_id, side, shares, aura_amount, created_at FROM trades WHERE id > ? ORDER BY id')
      .all(st.lastId);
    const touched = new Set();
    for (const t of fresh) {
      const tot = st.totals.get(t.user_id) ?? { trades: 0, volume: 0 };
      tot.trades += 1;
      tot.volume += t.aura_amount;
      st.totals.set(t.user_id, tot);
      st.window.push(windowRow(t));
      touched.add(t.user_id);
    }
    const holdingsOf = db.prepare('SELECT user_id, stock_id, shares, entry_basis FROM holdings WHERE user_id = ? AND shares > 0');
    for (const id of touched) st.holdings.set(id, holdingsOf.all(id));
    st.lastId = maxId;
  }
  const cutoff = Date.now() - WINDOW_MS;
  if (st.window.length && st.window[0].t <= cutoff) st.window = st.window.filter((t) => t.t > cutoff);
  return st;
}

// Same as liquidationValue (what selling `shares` into the pool pays after the fee), without
// building a quote object: this runs for every position, twice per period, on every refresh.
function sellValue(pool, shares) {
  const out = pool.aura_reserve - (pool.aura_reserve * pool.share_reserve) / (pool.share_reserve + shares);
  return out * (1 - config.tradeFee);
}

const windowRow = (t) => ({
  user: t.user_id,
  stock: t.stock_id,
  shares: t.side === 'buy' ? t.shares : -t.shares, // shares gained
  aura: t.side === 'buy' ? -t.aura_amount : t.aura_amount, // aura gained
  t: toMs(t.created_at),
});

// `fresh` rebuilds from scratch instead of topping up (tests use it to check the two agree).
export function leaderboardStats(db, { fresh = false } = {}) {
  const st = tradeState(db, fresh);
  const users = db.prepare(`SELECT id, username, aura, COALESCE(starting_aura, ${config.startingAura}) AS starting_aura, is_bot, created_at FROM users`).all();
  const stocks = db.prepare('SELECT id, symbol, starting_price, aura_reserve, share_reserve FROM stocks').all();
  const stockById = new Map(stocks.map((s) => [s.id, s]));
  const symbolOf = new Map(stocks.map((s) => [s.id, s.symbol]));

  const byUser = new Map(
    users.map((u) => {
      const tot = st.totals.get(u.id);
      return [u.id, { u, holdings: st.holdings.get(u.id) ?? [], trades: tot?.trades ?? 0, volume: tot?.volume ?? 0, holdingsValue: 0, best: null }];
    }),
  );

  for (const e of byUser.values()) {
    for (const h of e.holdings) {
      const value = sellValue(stockById.get(h.stock_id), h.shares);
      e.holdingsValue += value;
      // Best pick: the open position with the biggest % gain since it was bought.
      if (h.entry_basis >= MIN_PICK) {
        const gainPct = ((value - h.entry_basis) / h.entry_basis) * 100;
        if (!e.best || gainPct > e.best.gainPct) {
          e.best = { symbol: symbolOf.get(h.stock_id), gainPct, profit: value - h.entry_basis };
        }
      }
    }
  }

  // Net effect of each user's trades inside each period, from the 7-day window, in one pass.
  // Keys are numbers (user * KEY + stock) so this stays cheap with tens of thousands of trades.
  const now = Date.now();
  // Small enough that user * KEY + stock stays a small integer, which Maps hash fastest.
  const KEY = 2 ** Math.ceil(Math.log2(Math.max(2, ...stocks.map((s) => s.id + 1))));
  const periods = Object.entries(PERIODS).map(([name, days]) => {
    const from = now - days * 86_400_000;
    return { name, from, KEY, since: new Date(from).toISOString().slice(0, 19).replace('T', ' '), aura: new Map(), shares: new Map() };
  });
  for (const t of st.window) {
    for (const p of periods) {
      if (t.t <= p.from) continue;
      p.aura.set(t.user, (p.aura.get(t.user) ?? 0) + t.aura);
      const key = t.user * KEY + t.stock;
      p.shares.set(key, (p.shares.get(key) ?? 0) + t.shares);
    }
  }

  const held = new Set();
  for (const [id, e] of byUser) for (const h of e.holdings) held.add(id * KEY + h.stock_id);
  const past = {};
  for (const p of periods) p.held = held;
  for (const p of periods) past[p.name] = worthAt(db, byUser, stocks, p);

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

// Map of user id -> net worth at `period.since`, given each user's net trades after it.
function worthAt(db, byUser, stocks, period) {
  const { KEY } = period;
  // Pool price then: the last recorded price before then, or the listing price.
  const lastBefore = db.prepare(
    'SELECT price FROM price_history WHERE stock_id = ? AND recorded_at <= ? ORDER BY recorded_at DESC, id DESC LIMIT 1',
  );
  // Pool then: same k as now (fees grow it only slightly), at that price.
  const poolThen = new Map(
    stocks.map((s) => {
      const price = lastBefore.get(s.id, period.since)?.price ?? s.starting_price;
      const k = s.aura_reserve * s.share_reserve;
      return [s.id, { aura_reserve: Math.sqrt(k * price), share_reserve: Math.sqrt(k / price) }];
    }),
  );
  const sell = (stockId, shares) => (shares > 1e-9 ? sellValue(poolThen.get(stockId), shares) : 0);

  // Positions changed in the period but no longer held (sold out since), by user.
  const held = period.held;
  const soldOut = new Map();
  for (const [key, gained] of period.shares) {
    if (held.has(key)) continue;
    const user = Math.floor(key / KEY);
    const stock = key % KEY;
    if (!soldOut.has(user)) soldOut.set(user, []);
    soldOut.get(user).push([stock, -gained]);
  }

  const out = new Map();
  for (const [id, e] of byUser) {
    if (e.u.created_at > period.since) {
      out.set(id, e.u.starting_aura);
      continue;
    }
    let worth = e.u.aura - (period.aura.get(id) ?? 0);
    for (const h of e.holdings) worth += sell(h.stock_id, h.shares - (period.shares.get(id * KEY + h.stock_id) ?? 0));
    for (const [stock, shares] of soldOut.get(id) ?? []) worth += sell(stock, shares);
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
