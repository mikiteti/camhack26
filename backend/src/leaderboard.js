// Leaderboard stats for every user, kept up to date incrementally and cached for a minute.
//
// Net worth now  = liquid aura + what selling each position now would pay (fee and slippage
//                  included), so pumping a pool you own doesn't count as a gain.
// Net worth at T = the same, with every trade since T undone (aura and shares put back)
//                  and the shares sold into each pool as it stood at T.
// Users who joined after T are compared with the starting aura they joined with.
import { config } from './config.js';
import { round } from './amm.js';
import { replayShortEvent, shortEquity, shortEvents } from './shorts.js';

const PERIODS = { '24h': 1, '7d': 7 };
const CACHE_MS = 60_000; // a refresh walks every open position, so rebuild it once a minute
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
// just the new trades: per-user trade totals, every open position, and for each period (24h, 7d)
// the net aura and shares each user gained in it. Those period sums are kept running: new trades
// are added, and trades that slide out of a period are taken off again, so a refresh costs the
// trades since the last one rather than the whole week. The last 7 days of trades are kept in
// compact typed arrays for that. A full rebuild happens on the first call, if the log shrinks
// (a simulation reset), if timestamps move (`simulate --advance` in another process) or if a stock
// id outgrows the key space. Open positions are re-read every few minutes as a safety net, for
// holdings that change without a trade (a delisting pays holders out).
const HOLDINGS_MS = 5 * 60_000;
const WINDOW_MS = Math.max(...Object.values(PERIODS)) * 86_400_000;
const states = new WeakMap(); // db -> state
const toMs = (sqliteTime) => Date.parse(sqliteTime.replace(' ', 'T') + 'Z');
const TRADE_COLS = `id, user_id, stock_id, side, shares, aura_amount, CAST(strftime('%s', created_at) AS INTEGER) * 1000 AS t, created_at`;

// The 7-day window as columns: user, stock, shares gained, aura gained, time (ms).
class Window {
  constructor(size = 1024) {
    this.start = 0; // everything before this has left every period
    this.length = 0;
    this.resize(size);
  }
  // New arrays of `size`, holding entries [from, length) moved down to index 0. Returns the shift.
  resize(size, from = 0) {
    const cols = { user: Int32Array, stock: Int32Array, shares: Float64Array, aura: Float64Array, t: Float64Array };
    for (const [k, Type] of Object.entries(cols)) {
      const next = new Type(size);
      if (this[k]) next.set(this[k].subarray(from, this.length));
      this[k] = next;
    }
    this.length -= from;
    this.start -= from;
    return from;
  }
  push(row) {
    if (this.length === this.user.length) this.resize(this.user.length * 2);
    const i = this.length++;
    this.user[i] = row.user_id;
    this.stock[i] = row.stock_id;
    this.shares[i] = row.side === 'buy' ? row.shares : -row.shares;
    this.aura[i] = row.side === 'buy' ? -row.aura_amount : row.aura_amount;
    this.t[i] = row.t;
  }
}

function tradeState(db, fresh = false) {
  const { maxId } = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM trades').get();
  let st = states.get(db);
  const moved = st && st.lastId && db.prepare('SELECT created_at FROM trades WHERE id = ?').get(st.lastId)?.created_at !== st.lastAt;
  if (fresh || !st || moved || maxId < st.lastId) {
    const { maxStock } = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxStock FROM stocks').get();
    // Small enough that user * KEY + stock stays a small integer, which Maps hash fastest.
    const KEY = 2 ** Math.ceil(Math.log2(Math.max(2, (maxStock + 1) * 2)));
    st = { lastId: 0, lastAt: null, KEY, totals: new Map(), holdings: new Map(), window: new Window() };
    st.periods = Object.entries(PERIODS).map(([name, days]) => ({ name, ms: days * 86_400_000, head: 0, aura: new Map(), shares: new Map() }));
    for (const t of db.prepare('SELECT user_id, COUNT(*) AS n, SUM(aura_amount) AS vol FROM trades GROUP BY user_id').iterate()) {
      st.totals.set(t.user_id, { trades: t.n, volume: t.vol });
    }
    loadHoldings(db, st);
    const from = new Date(Date.now() - WINDOW_MS).toISOString().slice(0, 19).replace('T', ' ');
    let last = null;
    for (const t of db.prepare(`SELECT ${TRADE_COLS} FROM trades WHERE created_at > ? AND id <= ? ORDER BY created_at, id`).iterate(from, maxId)) {
      addToPeriods(st, t);
      st.window.push(t);
      if (!last || t.id > last.id) last = t;
    }
    st.lastId = maxId;
    st.lastAt = maxId ? (last?.id === maxId ? last.created_at : db.prepare('SELECT created_at FROM trades WHERE id = ?').get(maxId).created_at) : null;
    states.set(db, st);
  } else if (maxId > st.lastId) {
    const fresh = db.prepare(`SELECT ${TRADE_COLS} FROM trades WHERE id > ? ORDER BY id`).all(st.lastId);
    if (fresh.some((t) => t.stock_id * 2 >= st.KEY)) return tradeState(db, true); // a new stock outgrew the keys
    const touched = new Set();
    for (const t of fresh) {
      const tot = st.totals.get(t.user_id) ?? { trades: 0, volume: 0 };
      tot.trades += 1;
      tot.volume += t.aura_amount;
      st.totals.set(t.user_id, tot);
      addToPeriods(st, t);
      st.window.push(t);
      touched.add(t.user_id);
    }
    const holdingsOf = db.prepare('SELECT user_id, stock_id, shares, entry_basis FROM holdings WHERE user_id = ? AND shares > 0');
    for (const id of touched) st.holdings.set(id, holdingsOf.all(id).map(plainHolding));
    st.lastId = maxId;
    st.lastAt = fresh[fresh.length - 1].created_at;
  }
  if (Date.now() - st.holdingsAt > HOLDINGS_MS) loadHoldings(db, st);
  // Take off the trades that have slid out of each period since last time.
  const now = Date.now();
  const w = st.window;
  for (const p of st.periods) {
    const cutoff = now - p.ms;
    if (p.head < w.start) p.head = w.start;
    while (p.head < w.length && w.t[p.head] <= cutoff) {
      const i = p.head++;
      bump(p.aura, w.user[i], -w.aura[i]);
      bump(p.shares, w.user[i] * st.KEY + w.stock[i], -w.shares[i]);
    }
  }
  w.start = Math.min(...st.periods.map((p) => p.head));
  // Once most of the arrays are trades that left every period, move the rest down.
  if (w.start > 4096 && w.start > w.length / 2) {
    const shift = w.resize(Math.max(1024, 2 * (w.length - w.start)), w.start);
    for (const p of st.periods) p.head -= shift;
  }
  return st;
}

// Rows from node:sqlite have no prototype and are slow to read in hot loops; this runs over
// every open position several times per refresh, so keep holdings as ordinary objects.
const plainHolding = (h) => ({ user_id: h.user_id, stock_id: h.stock_id, shares: h.shares, entry_basis: h.entry_basis });

function loadHoldings(db, st) {
  st.holdings = new Map();
  for (const h of db.prepare('SELECT user_id, stock_id, shares, entry_basis FROM holdings WHERE shares > 0').iterate()) {
    if (!st.holdings.has(h.user_id)) st.holdings.set(h.user_id, []);
    st.holdings.get(h.user_id).push(plainHolding(h));
  }
  st.holdingsAt = Date.now();
}

function bump(map, key, by) {
  const v = (map.get(key) ?? 0) + by;
  if (Math.abs(v) < 1e-9) map.delete(key);
  else map.set(key, v);
}

// Every trade goes into every period; the heads take off whatever is older than the period.
function addToPeriods(st, t) {
  const shares = t.side === 'buy' ? t.shares : -t.shares;
  const aura = t.side === 'buy' ? -t.aura_amount : t.aura_amount;
  for (const p of st.periods) {
    bump(p.aura, t.user_id, aura);
    bump(p.shares, t.user_id * st.KEY + t.stock_id, shares);
  }
}

// Same as liquidationValue (what selling `shares` into the pool pays after the fee), without
// building a quote object: this runs for every position, twice per period, on every refresh.
function sellValue(pool, shares) {
  const out = pool.aura_reserve - (pool.aura_reserve * pool.share_reserve) / (pool.share_reserve + shares);
  return out * (1 - config.tradeFee);
}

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
  for (const p of db.prepare("SELECT * FROM short_positions WHERE status = 'OPEN'").iterate()) {
    const e = byUser.get(p.user_id);
    e.shortValue = (e.shortValue ?? 0) + shortEquity(stockById.get(p.stock_id), p);
  }

  // Net effect of each user's trades inside each period, kept running in the trade state.
  const now = Date.now();
  const { KEY } = st;
  const periods = st.periods.map((p) => ({
    name: p.name,
    KEY,
    from: now - p.ms,
    since: new Date(now - p.ms).toISOString().slice(0, 19).replace('T', ' '),
    aura: p.aura,
    shares: p.shares,
  }));

  const held = new Set();
  for (const [id, e] of byUser) for (const h of e.holdings) held.add(id * KEY + h.stock_id);
  const past = {};
  for (const p of periods) p.held = held;
  const shorts = shortEvents(db, Math.min(...periods.map((p) => p.from)));
  for (const p of periods) past[p.name] = worthAt(db, byUser, stocks, p, shorts);

  return users.map((u) => {
    const e = byUser.get(u.id);
    const netWorth = u.aura + e.holdingsValue + (e.shortValue ?? 0);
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
function worthAt(db, byUser, stocks, period, shorts) {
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
  const positions = new Map();
  const shortValue = new Map();
  for (const t of shorts) {
    if (t.created_at <= period.from) replayShortEvent(positions, t);
    else shortValue.set(t.user_id, (shortValue.get(t.user_id) ?? 0) - t.aura_delta);
  }
  for (const p of positions.values()) {
    shortValue.set(p.user_id, (shortValue.get(p.user_id) ?? 0) + shortEquity(poolThen.get(p.stock_id), p));
  }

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
    let worth = e.u.aura - (period.aura.get(id) ?? 0) + (shortValue.get(id) ?? 0);
    for (const h of e.holdings) worth += sell(h.stock_id, h.shares - (period.shares.get(id * KEY + h.stock_id) ?? 0));
    for (const [stock, shares] of soldOut.get(id) ?? []) worth += sell(stock, shares);
    out.set(id, worth);
  }
  return out;
}

// Stats are shared by every request for a minute.
export function cachedLeaderboard(db) {
  let cache = null;
  return () => {
    if (!cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), rows: leaderboardStats(db) };
    return cache.rows;
  };
}
