// Fast-forward the market: "what happens to everyone's stocks over the next N days?"
//
// 1. Every timestamp in the database moves N days into the past (trades, price history,
//    holdings, accounts, friends, messages, game progress...). Login sessions are left alone.
// 2. The existing bots then trade from N days ago until now through the real AMM, starting
//    from today's pools and balances. Each stock's "fair price" wanders around its aura rating
//    with its own volatility, hype spikes, panic sells and a market-wide mood, and bots trade
//    towards it, so prices move for real. Real players don't trade; their holdings just ride along.
//
// Everything stays consistent: balances, holdings, pools and price history all match the trade
// log afterwards (see verifyMarket). Run with `npm run simulate -- --advance 7`.

import { config } from './config.js';
import { SEED_STOCKS } from './seed.js';
import { quoteBuy, quoteSell } from './amm.js';
import { liquidateShorts, maintainShortsForStock, moveMarket } from './shorts.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;

// Same small seeded PRNG as simulate.js.
function rng(seedNum) {
  let a = seedNum >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const uni = (lo, hi) => lo + (hi - lo) * next();
  const normal = () => {
    const u = 1 - next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  const poisson = (lambda) => {
    if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal()));
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= next();
    } while (p > L);
    return k - 1;
  };
  const pick = (arr) => arr[Math.floor(next() * arr.length)];
  return { next, uni, normal, poisson, pick };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const floor4 = (n) => Math.floor(n * 10_000 + 1e-7) / 10_000;
const round4 = (n) => Math.round(n * 10_000) / 10_000;
const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const sqlTimeMs = (ms) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');
const parseSql = (s) => Date.parse(s.replace(' ', 'T') + 'Z');

function pulse(at, rise, half) {
  return (t) => {
    if (t < at) return 0;
    if (t < at + rise) return (t - at) / rise;
    return Math.pow(0.5, (t - at - rise) / half);
  };
}

const HOURLY = [
  0.55, 0.35, 0.22, 0.15, 0.12, 0.14, 0.25, 0.45, 0.7, 0.8, 0.85, 0.9, 1.0, 0.95, 0.9, 0.9, 1.0, 1.15, 1.3,
  1.45, 1.55, 1.5, 1.25, 0.9,
];
const rhythm = (ms) => {
  const d = new Date(ms);
  return HOURLY[d.getUTCHours()] * (d.getUTCDay() === 0 || d.getUTCDay() === 6 ? 1.15 : 1);
};

// ---------------------------------------------------------------- 1. shift time

// Moves every *_at timestamp and every `day` column back by `days` days. Sessions are skipped
// so nobody gets logged out.
export function shiftTime(db, days) {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'sessions'")
    .all()
    .map((t) => t.name);
  for (const table of tables) {
    for (const { name, type } of db.prepare(`PRAGMA table_info("${table}")`).all()) {
      if (name.endsWith('_at') && type === 'INTEGER') {
        db.prepare(`UPDATE "${table}" SET "${name}" = "${name}" - ?`).run(Math.round(days * DAY));
      } else if (name.endsWith('_at')) {
        // keep milliseconds where the column has them (price_history.recorded_at)
        const fmt = name === 'recorded_at' ? '%Y-%m-%d %H:%M:%f' : '%Y-%m-%d %H:%M:%S';
        db.exec(`UPDATE "${table}" SET "${name}" = strftime('${fmt}', "${name}", '-${days} days') WHERE "${name}" IS NOT NULL`);
      } else if (name === 'day') {
        // Day keys are part of primary keys: go via a far-away date so no row collides mid-update.
        db.exec(`UPDATE "${table}" SET day = date(day, '-36500 days')`);
        db.exec(`UPDATE "${table}" SET day = date(day, '+${36500 - days} days')`);
      }
    }
  }
}

// ---------------------------------------------------------------- 2. bots trade forward

export const ADVANCE_DEFAULTS = {
  days: 7,
  trades: undefined, // default: the same pace as the last `days` of history
  seed: undefined, // default: a fresh random week each run
  stepMinutes: 5,
};

export function advanceMarket(db, options = {}) {
  const opts = { ...ADVANCE_DEFAULTS, ...options };
  const seedNum = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const r = rng(seedNum);
  const fee = config.tradeFee;
  const maxShare = config.maxTradeShare;

  // How busy the market has been: keep the same pace for the new days.
  const recent = db.prepare(`SELECT COUNT(*) AS n FROM trades WHERE created_at >= datetime('now', '-${opts.days} days')`).get().n;
  const trades = opts.trades ?? Math.max(1000, recent);

  shiftTime(db, opts.days);

  const end = opts.endTime ?? Date.now() - 1000;
  const lastAt = db.prepare('SELECT MAX(created_at) AS t FROM trades').get().t;
  const lastShortAt = db.prepare('SELECT MAX(created_at) AS t FROM short_trades').get().t;
  const start = Math.max(end - opts.days * DAY, lastAt ? parseSql(lastAt) + 1000 : 0, (lastShortAt ?? -1) + 1);
  const stepMs = opts.stepMinutes * 60_000;
  const steps = Math.max(1, Math.round((end - start) / stepMs));
  const dtDays = stepMs / DAY;

  // ---- stocks, from today's pools
  const ratings = new Map(SEED_STOCKS.map((s) => [s.symbol.toUpperCase(), s.aura]));
  const stocks = db
    .prepare("SELECT id, symbol, starting_price, aura_reserve, share_reserve FROM stocks WHERE status = 'active' ORDER BY id")
    .all()
    .map((row) => {
      const price = row.aura_reserve / row.share_reserve;
      const rating = ratings.get(row.symbol.toUpperCase()) ?? price;
      const events = [];
      for (let i = r.poisson(0.45 * opts.days / 7 * 3); i > 0; i--) {
        events.push({ amp: r.uni(0.08, 0.35), shape: pulse(start + r.next() * (end - start), r.uni(1, 6) * HOUR, r.uni(8, 30) * HOUR) });
      }
      for (let i = r.poisson(0.3 * opts.days / 7 * 3); i > 0; i--) {
        events.push({ amp: -r.uni(0.08, 0.3), shape: pulse(start + r.next() * (end - start), r.uni(0.3, 2) * HOUR, r.uni(6, 24) * HOUR) });
      }
      return {
        id: row.id,
        symbol: row.symbol,
        a: row.aura_reserve,
        s: row.share_reserve,
        startPrice: price,
        rating,
        // Fair price starts where the market is and drifts back towards the aura rating.
        ou: Math.log(price / rating),
        vol: r.uni(0.04, 0.12) * (rating < 15 ? 1.3 : 1), // per sqrt(day), in log price
        beta: r.uni(0.5, 1.5),
        popularity: (0.2 + Math.pow(rating / 50, 0.7)) * r.uni(0.5, 1.6),
        events,
        buzz: 0,
        holders: [],
      };
    });
  const stockIndex = new Map(stocks.map((st, i) => [st.id, i]));

  const market = [
    { amp: -r.uni(0.05, 0.2), shape: pulse(start + r.uni(0.15, 0.85) * (end - start), 2 * HOUR, r.uni(12, 36) * HOUR) },
    { amp: r.uni(0.05, 0.15), shape: pulse(start + r.uni(0.1, 0.9) * (end - start), 6 * HOUR, r.uni(24, 48) * HOUR) },
  ];

  // ---- bots, from today's balances and holdings
  const bots = db
    .prepare('SELECT id, username, aura FROM users WHERE is_bot = 1 ORDER BY id')
    .all()
    .map((u) => ({
      id: u.id,
      cash: u.aura,
      holdings: new Map(),
      activity: Math.exp(r.normal() * 0.8),
      size: r.next() < 0.03 ? r.uni(2, 4) : Math.exp(r.normal() * 0.5),
      paperHands: r.next() < 0.3,
      leave: r.next() < 0.1 ? start + r.uni(0.5, opts.days) * DAY : Infinity, // some drift off
    }));
  if (!bots.length) throw new Error('No bots to trade. Run the simulation first.');
  const botById = new Map(bots.map((b) => [b.id, b]));
  for (const h of db.prepare('SELECT h.user_id, h.stock_id, h.shares, h.cost_basis, h.entry_basis FROM holdings h JOIN users u ON u.id = h.user_id WHERE u.is_bot = 1').all()) {
    const b = botById.get(h.user_id);
    const i = stockIndex.get(h.stock_id);
    b.holdings.set(i, { shares: h.shares, cost: h.cost_basis, entry: h.entry_basis ?? h.cost_basis, touched: false });
    stocks[i].holders.push(b);
  }
  const maxActivity = Math.max(...bots.map((b) => b.activity));
  const weightSum = bots.reduce((s, b) => s + b.activity, 0);
  let rhythmSum = 0;
  for (let i = 0; i < steps; i++) rhythmSum += rhythm(start + i * stepMs);
  const ratePerStep = trades / rhythmSum;

  // ---- writes
  const insertTrade = db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertPrice = db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)');
  const shortMarkets = new Set(db.prepare("SELECT DISTINCT stock_id FROM short_positions WHERE status = 'OPEN'").all().map((p) => p.stock_id));
  const shortPool = db.prepare('SELECT aura_reserve, share_reserve FROM stocks WHERE id = ?');
  const syncShortPool = (st) => {
    const pool = shortPool.get(st.id);
    st.a = pool.aura_reserve;
    st.s = pool.share_reserve;
  };
  let tradeCount = 0;
  const record = (b, st, q, t) => {
    st.a = q.newAuraReserve;
    st.s = q.newShareReserve;
    insertTrade.run(b.id, st.id, q.side, q.shares, q.aura, q.pricePerShare, q.priceAfter, sqlTime(t));
    if (shortMarkets.has(st.id)) {
      moveMarket(db, st.id, q, t);
      liquidateShorts(db, st.id, t);
      syncShortPool(st);
    } else insertPrice.run(st.id, q.priceAfter, sqlTimeMs(t));
    tradeCount++;
  };

  const buy = (b, i, st, auraBudget, t) => {
    const spend = Math.min(auraBudget, b.cash);
    if (spend < 10) return;
    const shares = Math.min(floor4(st.s - (st.a * st.s) / (st.a + spend / (1 + fee))), floor4(st.s * maxShare));
    if (shares < 0.0001) return;
    const q = quoteBuy({ aura_reserve: st.a, share_reserve: st.s }, shares, fee);
    if (q.aura > b.cash) return;
    b.cash -= q.aura;
    const h = b.holdings.get(i);
    if (h) {
      h.shares = round4(h.shares + shares);
      h.cost += q.aura;
      h.entry += shares * q.priceBefore;
      h.touched = true;
    } else {
      b.holdings.set(i, { shares, cost: q.aura, entry: shares * q.priceBefore, touched: true });
      st.holders.push(b);
    }
    record(b, st, q, t);
  };

  const sell = (b, i, st, shares, t) => {
    const h = b.holdings.get(i);
    shares = shares >= h.shares * 0.98 ? h.shares : floor4(shares);
    shares = Math.min(shares, floor4(st.s * maxShare));
    if (shares < 0.0001 || shares * (st.a / st.s) < 5) return;
    const q = quoteSell({ aura_reserve: st.a, share_reserve: st.s }, shares, fee);
    b.cash += q.aura;
    const remaining = round4(h.shares - shares);
    if (remaining <= 1e-9) {
      b.holdings.delete(i);
      st.holders.splice(st.holders.indexOf(b), 1);
      sold.add(`${b.id}:${st.id}`);
    } else {
      h.cost *= remaining / h.shares;
      h.entry *= remaining / h.shares;
      h.shares = remaining;
      h.touched = true;
    }
    record(b, st, q, t);
  };
  const sold = new Set(); // positions closed out completely

  const pickBot = (t, ok) => {
    for (let tries = 0; tries < 30; tries++) {
      const b = bots[Math.floor(r.next() * bots.length)];
      if (b.leave <= t) continue;
      if (r.next() * maxActivity > b.activity * 1.5) continue;
      if (ok(b)) return b;
    }
    return null;
  };

  for (let step = 0; step < steps; step++) {
    const t = start + step * stepMs;
    let mood = 0;
    let fear = 0;
    for (const m of market) {
      const v = m.shape(t);
      mood += m.amp * v;
      if (m.amp < 0) fear += v;
    }

    const weights = new Array(stocks.length);
    const targets = new Array(stocks.length);
    let totalWeight = 0;
    for (let i = 0; i < stocks.length; i++) {
      const st = stocks[i];
      st.ou += -0.25 * st.ou * dtDays + st.vol * Math.sqrt(dtDays) * r.normal(); // slow pull back to the rating
      let ev = 0;
      let buzz = 0;
      for (const e of st.events) {
        const v = e.shape(t);
        ev += e.amp * v;
        buzz += v;
      }
      st.buzz = buzz;
      const lt = Math.log(st.rating) + st.ou + ev + st.beta * mood;
      targets[i] = Math.exp(lt);
      const gap = lt - Math.log(st.a / st.s);
      weights[i] = st.popularity * (1 + 3 * Math.min(buzz, 2)) * (1 + 5 * Math.min(Math.abs(gap), 1));
      totalWeight += weights[i];
    }

    const n = r.poisson(ratePerStep * rhythm(t));
    const offsets = Array.from({ length: n }, () => r.next() * stepMs).sort((p, q) => p - q);
    for (const off of offsets) {
      const tt = Math.floor(t + off);
      let roll = r.next() * totalWeight;
      let i = 0;
      while (i < stocks.length - 1 && roll >= weights[i]) roll -= weights[i++];
      const st = stocks[i];
      if (shortMarkets.has(st.id)) {
        maintainShortsForStock(db, st.id, tt);
        syncShortPool(st);
      }
      const price = st.a / st.s;
      const gap = Math.log(targets[i] / price);
      const k = st.a * st.s;

      if (r.next() < sigmoid(7 * gap + 0.1)) {
        const b = pickBot(tt, (c) => c.cash > 50);
        if (!b) continue;
        const usual = b.cash * clamp(0.05 * b.size * Math.exp(0.5 * r.normal()), 0.01, 0.7);
        const amount = gap > 0.01
          ? Math.min(usual * 2.5, Math.max((Math.sqrt(k * targets[i]) - st.a) * (1 + fee) * r.uni(0.2, 1.0), usual * 0.2))
          : usual * 0.25;
        buy(b, i, st, amount, tt);
      } else {
        if (!st.holders.length) continue;
        let b = null;
        for (let tries = 0; tries < 10 && !b; tries++) {
          const c = r.pick(st.holders);
          if (c.leave > tt) b = c;
        }
        if (!b) continue;
        const held = b.holdings.get(i).shares;
        let shares;
        if (b.paperHands && (fear > 0.3 || gap < -0.25) && r.next() < 0.6) shares = held;
        else if (gap < -0.01) {
          const toFair = Math.sqrt(k / targets[i]) - st.s;
          shares = Math.min(held * r.uni(0.3, 1.0), Math.max(toFair * r.uni(0.2, 1.0), held * 0.1));
        } else shares = held * r.uni(0.05, 0.35);
        sell(b, i, st, shares, tt);
      }
    }
  }

  // ---- save the end state
  const updateStock = db.prepare('UPDATE stocks SET aura_reserve = ?, share_reserve = ? WHERE id = ?');
  for (const st of stocks) {
    if (shortMarkets.has(st.id)) {
      maintainShortsForStock(db, st.id, end);
      syncShortPool(st);
    } else updateStock.run(st.a, st.s, st.id);
  }
  const updateBot = db.prepare('UPDATE users SET aura = ? WHERE id = ?');
  const upsertHolding = db.prepare(`
    INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, stock_id) DO UPDATE SET shares = excluded.shares, cost_basis = excluded.cost_basis,
      entry_basis = excluded.entry_basis, updated_at = excluded.updated_at`);
  const deleteHolding = db.prepare('DELETE FROM holdings WHERE user_id = ? AND stock_id = ?');
  const lastTradeAt = db.prepare('SELECT MAX(created_at) AS at FROM trades WHERE user_id = ? AND stock_id = ?');
  for (const b of bots) {
    updateBot.run(Math.max(0, b.cash), b.id);
    for (const [i, h] of b.holdings) {
      if (h.touched) upsertHolding.run(b.id, stocks[i].id, h.shares, h.cost, h.entry, lastTradeAt.get(b.id, stocks[i].id).at);
    }
  }
  for (const key of sold) {
    const [userId, stockId] = key.split(':').map(Number);
    const b = botById.get(userId);
    if (!b.holdings.has(stockIndex.get(stockId))) deleteHolding.run(userId, stockId);
  }

  const moves = stocks.map((st) => st.a / st.s / st.startPrice - 1).sort((p, q) => p - q);
  return {
    seed: seedNum,
    from: new Date(start).toISOString(),
    to: new Date(end).toISOString(),
    trades: tradeCount,
    priceMoves: { min: moves[0], median: moves[Math.floor(moves.length / 2)], max: moves[moves.length - 1] },
  };
}
