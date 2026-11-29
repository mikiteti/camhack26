// Backdated market simulation.
//
// Fills the exchange with believable history: simulated traders ("bots") join over the past
// few weeks, each with the normal starting aura, and buy and sell through the real AMM maths.
// Every trade is written with a backdated timestamp, so trades, holdings, price history, pools
// and balances all agree with each other, exactly as if those people had really traded.
//
// Each stock is listed at 10-20% of its aura rating and climbs towards the rating along its own
// growth curve, with hype spikes, panic sells, market-wide dips, daily rhythms and per-stock
// volatility on the way. Prices end close to the aura rating, and pools are sized so that a
// real player's trades still move prices noticeably without breaking them.
//
// Run `npm run simulate -- --help` for options. Needs a market with no trades yet, or --reset.

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { openDb, transaction } from './db.js';
import { seed, SEED_STOCKS } from './seed.js';
import { quoteBuy, quoteSell } from './amm.js';
import { advanceMarket } from './advance.js';
import { shortValueOf, liquidateShorts } from './shorts.js';
import { isRetired } from './retiredStocks.js';
import { maxOpenShorts, shortFractionFor } from './shortMix.js';

export const DEFAULTS = {
  bots: 2000, // simulated traders
  botAura: 1_000_000, // what each bot started with: the early crowd got a bigger welcome bonus than players do now
  days: 30, // how far back the history goes
  trades: 150_000, // roughly how many trades to generate
  seed: 2026, // random seed: same seed + same stocks = same history
  investedShare: 0.6, // share of all bot aura that ends up in the pools; sets pool depth
  stepMinutes: 5,
  endTime: undefined, // ms timestamp the history ends at (default: now)
  relist: 0, // catalogue memes that start out missing and get listed by bots during the history
  keepBots: false, // reuse the bot accounts already in the database instead of making new ones
  shortShare: 0, // share of the short reserve and short-interest caps bots may use for shorts (0 = no shorts)
};

const DAY = 86_400_000;
const HOUR = 3_600_000;

// ---------------------------------------------------------------- randomness

export function rng(seedNum) {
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
const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const sqlTimeMs = (ms) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');

// Logistic curve rescaled so it goes exactly from 0 at x=0 to 1 at x=1.
function sCurve(mid, steep) {
  const f = (x) => 1 / (1 + Math.exp(-steep * (x - mid)));
  const f0 = f(0);
  const f1 = f(1);
  return (x) => (f(x) - f0) / (f1 - f0);
}

// A spike: ramps up over `rise` ms, then decays with half-life `half` ms.
function pulse(at, rise, half) {
  return (t) => {
    if (t < at) return 0;
    if (t < at + rise) return (t - at) / rise;
    return Math.pow(0.5, (t - at - rise) / half);
  };
}

// Share of trading that happens at each UTC hour (UK evenings are busiest).
const HOURLY = [
  0.55, 0.35, 0.22, 0.15, 0.12, 0.14, 0.25, 0.45, 0.7, 0.8, 0.85, 0.9, 1.0, 0.95, 0.9, 0.9, 1.0, 1.15, 1.3,
  1.45, 1.55, 1.5, 1.25, 0.9,
];
const rhythm = (ms) => {
  const d = new Date(ms);
  const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
  return HOURLY[d.getUTCHours()] * (weekend ? 1.15 : 1);
};

// ---------------------------------------------------------------- usernames

const NAME_A = [
  'aura', 'sigma', 'based', 'diamond', 'paper', 'moon', 'rizz', 'mog', 'goblin', 'cozy', 'feral', 'giga', 'mega',
  'lowkey', 'highkey', 'unhinged', 'chill', 'cracked', 'goated', 'bussin', 'skibidi', 'npc', 'main', 'side', 'tiny',
  'big', 'sleepy', 'salty', 'spicy', 'crispy', 'silent', 'loud', 'lucky', 'cursed', 'blessed', 'turbo', 'hyper',
  'cosmic', 'quantum', 'retro', 'neon', 'velvet', 'golden', 'silver', 'rusty', 'frosty', 'sunny', 'stormy', 'wild',
];
const NAME_B = [
  'hands', 'trader', 'farmer', 'enjoyer', 'merchant', 'gremlin', 'goose', 'capy', 'raccoon', 'crow', 'cat', 'frog',
  'shark', 'bull', 'bear', 'ape', 'whale', 'shrimp', 'wizard', 'knight', 'goblin', 'bard', 'lord', 'queen', 'king',
  'chad', 'stacy', 'bro', 'gamer', 'nerd', 'student', 'intern', 'degen', 'hodler', 'flipper', 'oracle', 'prophet',
  'baron', 'mogger', 'sniper', 'pilot', 'chef', 'monk', 'ghost', 'pigeon', 'otter', 'moth', 'toad', 'loaf',
];
const FIRST = [
  'alex', 'sam', 'jordan', 'charlie', 'max', 'leo', 'mia', 'zoe', 'noah', 'ella', 'finn', 'ruby', 'theo', 'isla',
  'oscar', 'freya', 'kai', 'nina', 'omar', 'priya', 'arjun', 'mei', 'yuki', 'lena', 'tomas', 'eva', 'luca', 'ava',
  'ben', 'hana', 'ravi', 'sofia', 'jack', 'amy', 'dan', 'jess', 'tom', 'lily', 'josh', 'grace', 'matt', 'chloe',
];

export function makeUsername(r) {
  const a = r.pick(NAME_A);
  const b = r.pick(NAME_B);
  const n = Math.floor(r.uni(1, 1000));
  const yr = Math.floor(r.uni(98, 112)) % 100;
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  switch (Math.floor(r.next() * 7)) {
    case 0: return `${a}_${b}`;
    case 1: return `${a}${b}${n}`;
    case 2: return `${cap(a)}${cap(b)}`;
    case 3: return `${r.pick(FIRST)}_${b}`;
    case 4: return `${r.pick(FIRST)}${String(yr).padStart(2, '0')}`;
    case 5: return `xX_${b}_Xx`;
    default: return `${r.pick(FIRST)}_${a}${Math.floor(r.uni(1, 100))}`;
  }
}

// ---------------------------------------------------------------- main

export function simulate(db, options = {}) {
  if (db.prepare('SELECT 1 FROM short_positions LIMIT 1').get()) throw new Error('This market has short history. Use a fresh database or --reset.');
  const opts = { ...DEFAULTS, ...options };
  const existingBots = opts.keepBots ? db.prepare('SELECT id, username FROM users WHERE is_bot = 1 ORDER BY id').all() : [];
  if (existingBots.length) opts.bots = existingBots.length;
  const r = rng(opts.seed);
  const fee = config.tradeFee;
  const startAura = opts.botAura;
  const maxShare = config.maxTradeShare;

  const end = opts.endTime ?? Date.now() - 60_000;
  const start = end - opts.days * DAY;
  const stepMs = opts.stepMinutes * 60_000;
  const steps = Math.round((end - start) / stepMs);

  // ---- stocks: listing price, pool size and the path each one takes to its aura rating
  const ratings = new Map(SEED_STOCKS.map((s) => [s.symbol.toUpperCase(), s.aura]));
  const rows = db.prepare('SELECT id, symbol, starting_price, creator_id FROM stocks ORDER BY id').all();
  if (!rows.length) throw new Error('No stocks listed. Run the seed first.');

  const stocks = rows.map((row) => {
    const target = ratings.get(row.symbol.toUpperCase()) ?? row.starting_price;
    const startFrac = r.uni(0.1, 0.2);
    const hypeCount = r.poisson(1.3);
    const panicCount = r.poisson(0.8);
    const events = [];
    for (let i = 0; i < hypeCount; i++) {
      events.push({
        amp: r.uni(0.2, 0.9),
        shape: pulse(start + r.uni(0.05, 0.95) * (end - start), r.uni(1, 6) * HOUR, r.uni(10, 40) * HOUR),
      });
    }
    for (let i = 0; i < panicCount; i++) {
      events.push({
        amp: -r.uni(0.15, 0.45),
        shape: pulse(start + r.uni(0.1, 0.95) * (end - start), r.uni(0.3, 2) * HOUR, r.uni(6, 30) * HOUR),
      });
    }
    return {
      id: row.id,
      symbol: row.symbol,
      target,
      startFrac,
      startPrice: target * startFrac,
      growth: sCurve(r.uni(0.25, 0.8), r.uni(5, 12)),
      vol: r.uni(0.12, 0.4) * (target < 15 ? 1.4 : 1), // per sqrt(day), in log price
      ou: 0,
      beta: r.uni(0.5, 1.5), // sensitivity to market-wide moves
      popularity: (0.2 + Math.pow(target / 50, 0.7)) * r.uni(0.5, 1.6),
      // Pool depth: popular stocks get deeper pools, but only gently, so penny stocks aren't fragile.
      depthWeight: Math.pow(Math.max(target, 10), 0.25) * r.uni(0.85, 1.2),
      events,
      buzz: 0, // how much attention events are bringing right now
      a: 0, // pool aura reserve
      s: 0, // pool share reserve
      holders: [], // bot indexes currently holding this stock
      shorts: [], // open bot shorts on this stock
    };
  });

  // Memes that bots list during the history. They don't exist until their listing time, then open
  // like any player listing (listing price, listing pool, the creator's buy) and grow towards
  // their aura rating from there. Picked from memes rated well above the listing price, so they rise.
  const relisted = [];
  if (opts.relist > 0) {
    const candidates = stocks
      .map((st, i) => i)
      .filter((i) => rows[i].creator_id == null && ratings.has(stocks[i].symbol.toUpperCase()) && !isRetired(stocks[i].symbol))
      .filter((i) => stocks[i].target >= config.listingStartPrice * 1.5);
    while (relisted.length < opts.relist && candidates.length) relisted.push(candidates.splice(Math.floor(r.next() * candidates.length), 1)[0]);
    relisted.forEach((i, k) => {
      const st = stocks[i];
      // spread out over the history, one every few days, the last few close to the end
      st.listAt = start + (0.04 + (0.92 * (k + r.uni(0.1, 0.9))) / relisted.length) * (end - start);
      st.listed = false;
      st.startPrice = config.listingStartPrice;
      st.s = config.listingPoolShares;
      st.a = st.s * st.startPrice;
      st.growth = sCurve(r.uni(0.2, 0.6), r.uni(5, 10));
    });
  }

  // Pool sizes: work out how much aura the bots can put in overall, then share it out so each
  // pool climbs from its listing price to its rating with that much buying. Higher-rated stocks
  // get deeper pools. Buying from p0 to T in a pool that ends with R aura costs R*(1-sqrt(p0/T)).
  const budget = opts.investedShare * opts.bots * startAura;
  const unitCost = stocks.reduce((sum, st) => (st.listAt ? sum : sum + st.depthWeight * (1 - Math.sqrt(st.startFrac))), 0);
  for (const st of stocks) {
    if (st.listAt) continue;
    const endAura = (budget / unitCost) * st.depthWeight;
    const endShares = endAura / st.target;
    st.s = endShares / Math.sqrt(st.startFrac);
    st.a = st.s * st.startPrice;
  }

  // Market-wide moods: a couple of crashes and a rally that hit every stock at once.
  const market = [
    { amp: -r.uni(0.15, 0.3), shape: pulse(start + r.uni(0.3, 0.55) * (end - start), 2 * HOUR, r.uni(18, 36) * HOUR) },
    { amp: -r.uni(0.1, 0.25), shape: pulse(start + r.uni(0.65, 0.85) * (end - start), 1 * HOUR, r.uni(12, 24) * HOUR) },
    { amp: r.uni(0.08, 0.18), shape: pulse(start + r.uni(0.2, 0.9) * (end - start), 6 * HOUR, r.uni(24, 48) * HOUR) },
  ];

  // ---- bots: when they join, how long they stay active, and how they trade
  const userGrowth = sCurve(r.uni(0.5, 0.65), r.uni(6, 9));
  const invGrowth = (u) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (userGrowth(mid) < u) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  const launchCrowd = 0.04; // share of bots there on day one
  const bots = [];
  const taken = new Set(db.prepare('SELECT username FROM users').all().map((u) => u.username.toLowerCase()));
  for (let i = 0; i < opts.bots; i++) {
    const u = (i + r.next()) / opts.bots;
    const x = u < launchCrowd ? r.uni(0, 0.01) : invGrowth((u - launchCrowd) / (1 - launchCrowd));
    const join = Math.min(end - stepMs, start + x * (end - start) + r.uni(0, 2) * HOUR);
    let name;
    if (!existingBots.length) {
      do name = makeUsername(r);
      while (name.length > 20 || name.length < 3 || taken.has(name.toLowerCase()));
      taken.add(name.toLowerCase());
    }
    const kind = r.next();
    bots.push({
      name,
      join,
      // Most people stick around; some drift off after a few days and leave their bags.
      leave: r.next() < 0.25 ? join + r.uni(1, 10) * DAY : Infinity,
      activity: Math.exp(r.normal() * 0.8), // a few people trade a lot
      size: kind < 0.03 ? r.uni(2, 4) : Math.exp(r.normal() * 0.5), // whales go big
      paperHands: r.next() < 0.3, // sells everything when things look scary
      shortFrac: 0, // share of their trades that are shorts (set from the id once it's known)
      shorts: [], // open short positions
      shortCollateral: 0,
      cash: startAura,
      holdings: new Map(), // stock index -> { shares, cost, entry }
      id: 0,
    });
  }
  bots.sort((x, y) => x.join - y.join);
  // Existing accounts join in the order they were made.
  existingBots.forEach((u, i) => {
    bots[i].id = u.id;
    bots[i].name = u.username;
  });

  // Calibrate the trade rate so the total comes out near opts.trades.
  const activeWeightAt = (t) => bots.reduce((sum, b) => (b.join <= t && b.leave > t ? sum + b.activity : sum), 0);
  let weightSum = 0;
  for (let i = 0; i < steps; i += 6) weightSum += activeWeightAt(start + i * stepMs) * rhythm(start + i * stepMs) * 6;
  const ratePerWeightStep = opts.trades / weightSum;
  const maxActivity = Math.max(...bots.map((b) => b.activity));

  // ---- database writes
  const passwordHash = bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), 10); // nobody knows it
  const insertBot = db.prepare(
    'INSERT INTO users (username, password_hash, aura, starting_aura, is_bot, created_at) VALUES (?, ?, ?, ?, 1, ?)',
  );
  const insertTrade = db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertPrice = db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)');

  db.prepare('DELETE FROM price_history').run();
  for (const st of stocks) if (!st.listAt) insertPrice.run(st.id, st.startPrice, sqlTimeMs(start));
  if (existingBots.length) {
    const updateExisting = db.prepare('UPDATE users SET aura = ?, starting_aura = ?, created_at = ? WHERE id = ?');
    for (const b of bots) updateExisting.run(startAura, startAura, sqlTime(b.join), b.id);
  } else {
    for (const b of bots) b.id = Number(insertBot.run(b.name, passwordHash, startAura, startAura, sqlTime(b.join)).lastInsertRowid);
  }

  if (opts.shortShare > 0) for (const b of bots) b.shortFrac = shortFractionFor(b.id);

  // ---- the market
  let tradeCount = 0;
  const active = [];
  let nextJoin = 0;
  const dtDays = stepMs / DAY;

  const logTarget = (st, x, t, marketMood) => {
    const gx = st.listAt ? clamp((t - st.listAt) / (end - st.listAt), 0, 1) : x; // listed memes grow from their listing
    const base = Math.log(st.startPrice) + st.growth(gx) * Math.log(st.target / st.startPrice);
    const taper = 0.2 + 0.8 * clamp((1 - x) * 8, 0, 1); // calm down near the end so prices land on the rating
    let ev = 0;
    let buzz = 0;
    for (const e of st.events) {
      const v = e.shape(t);
      ev += e.amp * v;
      buzz += v;
    }
    st.buzz = buzz;
    return base + (st.ou + ev + st.beta * marketMood) * taper;
  };

  const pickActiveBot = (ok) => {
    for (let tries = 0; tries < 30 && active.length; tries++) {
      const i = Math.floor(r.next() * active.length);
      const b = active[i];
      if (b.leave <= currentT) {
        active[i] = active[active.length - 1];
        active.pop();
        continue;
      }
      if (r.next() * maxActivity > b.activity * 1.5) continue;
      if (ok(b)) return b;
    }
    return null;
  };

  const buy = (b, stIdx, st, auraBudget, t) => {
    const spend = Math.min(auraBudget, b.cash);
    if (spend < 10) return;
    // shares that `spend` aura buys, fee included
    // whole shares: the nearest number `spend` buys, one fewer if that costs more than the bot has
    let shares = Math.min(Math.round(st.s - (st.a * st.s) / (st.a + spend / (1 + fee))), Math.floor(st.s * maxShare));
    if (shares < 1) return;
    let q = quoteBuy({ aura_reserve: st.a, share_reserve: st.s }, shares, fee);
    if (q.aura > b.cash) {
      if (--shares < 1) return;
      q = quoteBuy({ aura_reserve: st.a, share_reserve: st.s }, shares, fee);
    }
    b.cash -= q.aura;
    const h = b.holdings.get(stIdx);
    if (h) {
      h.shares += shares;
      h.cost += q.aura;
      h.entry += shares * q.priceBefore;
    } else {
      b.holdings.set(stIdx, { shares, cost: q.aura, entry: shares * q.priceBefore });
      st.holders.push(b);
    }
    record(b, st, q, t);
  };

  const sell = (b, stIdx, st, shares, t) => {
    if (st.creator === b && t < st.lockUntil) return; // creators can't sell their own meme straight away
    const h = b.holdings.get(stIdx);
    shares = shares >= h.shares * 0.98 ? h.shares : Math.round(shares); // whole shares
    shares = Math.min(shares, Math.floor(st.s * maxShare)); // same per-trade limit as the API
    if (shares < 1 || shares * (st.a / st.s) < 5) return; // nobody bothers selling crumbs
    const q = quoteSell({ aura_reserve: st.a, share_reserve: st.s }, shares, fee);
    b.cash += q.aura;
    const remaining = h.shares - shares;
    if (remaining <= 1e-9) {
      b.holdings.delete(stIdx);
      st.holders.splice(st.holders.indexOf(b), 1);
    } else {
      h.cost *= remaining / h.shares;
      h.entry *= remaining / h.shares;
      h.shares = remaining;
    }
    record(b, st, q, t);
  };

  const record = (b, st, q, t) => {
    st.a = q.newAuraReserve;
    st.s = q.newShareReserve;
    insertTrade.run(b.id, st.id, q.side, q.shares, q.aura, q.pricePerShare, q.priceAfter, sqlTime(t));
    insertPrice.run(st.id, q.priceAfter, sqlTimeMs(t));
    tradeCount++;
    if (st.shorts.length) liquidate(st, t);
  };

  // ---- shorts, with the same maths, limits and bookkeeping as shorts.js (collateral, escrow,
  // 48 h expiry, liquidation, the shared reserve), all in memory and written as they happen.
  const insertShort = db.prepare(`
    INSERT INTO short_positions (user_id, stock_id, shares, entry_price, collateral, escrow, opened_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const finishShort = db.prepare(`
    UPDATE short_positions SET shares = 0, collateral = 0, escrow = 0, status = ?, reason = ?, closed_at = ?, revision = revision + 1
    WHERE id = ?`);
  const insertShortTrade = db.prepare(`INSERT INTO short_trades
    (position_id, kind, shares, price_per_share, price_after, fee, aura_delta, pnl, reserve_loss, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  if (opts.shortReserve != null) db.prepare('UPDATE short_reserve SET aura = ? WHERE id = 1').run(opts.shortReserve);
  const reserve = { aura: db.prepare('SELECT aura FROM short_reserve WHERE id = 1').get()?.aura ?? 0, botEscrow: 0, deficits: 0 };
  const shortStats = { opened: 0, CLOSE: 0, EXPIRED: 0, LIQUIDATED: 0 };
  const share = opts.shortShare;
  const poolOf = (st) => ({ aura_reserve: st.a, share_reserve: st.s });
  const buybackCost = (st, shares) => quoteBuy(poolOf(st), shares, fee).aura;
  const underwater = (st, p) => p.shares >= st.s || buybackCost(st, p.shares) - p.escrow >= p.collateral * config.shortLossRatio;
  const sum = (arr, f) => arr.reduce((acc, x) => acc + x[f], 0);

  const openShort = (b, st, auraAmount, t) => {
    if (!(share > 0)) return false;
    if (isRetired(st.symbol) || b.shorts.length >= maxOpenShorts(b.shortFrac) || b.shorts.some((p) => p.st === st)) return false;
    const price = st.a / st.s;
    const shares = Math.min(Math.round(auraAmount / price), Math.floor(st.s * maxShare));
    if (shares < 1) return false;
    const gross = quoteSell(poolOf(st), shares);
    const exec = quoteSell(poolOf(st), shares, fee);
    const collateral = gross.aura * config.shortCollateralRatio;
    const escrow = exec.aura;
    if (collateral > config.shortMaxPositionAura || collateral > b.cash) return false;
    if (b.shortCollateral + collateral > config.shortMaxUserAura) return false;
    if (st.shorts.length >= config.shortMaxMemePositions * share) return false;
    if (sum(st.shorts, 'collateral') + collateral > config.shortMaxMemeAura * share) return false;
    if (sum(st.shorts, 'shares') + shares > st.s * config.shortMaxMemeShare * share) return false;
    if (reserve.botEscrow + escrow > reserve.aura * share) return false;
    const p = { b, st, shares, collateral, escrow, expiresAt: t + config.shortDurationHours * HOUR };
    if (underwater({ a: exec.newAuraReserve, s: exec.newShareReserve }, p)) return false;
    p.id = Number(insertShort.run(b.id, st.id, shares, gross.pricePerShare, collateral, escrow, t, p.expiresAt).lastInsertRowid);
    insertShortTrade.run(p.id, 'OPEN', shares, gross.pricePerShare, exec.priceAfter, gross.aura - exec.aura, -collateral, 0, 0, t);
    b.cash -= collateral;
    b.shortCollateral += collateral;
    b.shorts.push(p);
    st.shorts.push(p);
    reserve.botEscrow += escrow;
    st.a = exec.newAuraReserve;
    st.s = exec.newShareReserve;
    insertPrice.run(st.id, exec.priceAfter, sqlTimeMs(t));
    shortStats.opened++;
    return true;
  };

  // Buys the shares back and pays out what's left of collateral + escrow, like settle() in shorts.js.
  const settleShort = (p, kind, t) => {
    const { st, b } = p;
    p.settled = true;
    const q = quoteBuy(poolOf(st), p.shares, fee);
    const gross = quoteBuy(poolOf(st), p.shares);
    const pnl = p.escrow - q.aura;
    const payout = Math.max(0, p.collateral + pnl);
    const deficit = Math.max(0, -p.collateral - pnl);
    reserve.aura -= deficit;
    reserve.deficits += deficit;
    reserve.botEscrow -= p.escrow;
    b.cash += payout;
    b.shortCollateral -= p.collateral;
    b.shorts.splice(b.shorts.indexOf(p), 1);
    st.shorts.splice(st.shorts.indexOf(p), 1);
    finishShort.run(kind === 'CLOSE' ? 'CLOSED' : kind, kind, t, p.id);
    insertShortTrade.run(p.id, kind, p.shares, gross.pricePerShare, q.priceAfter, q.aura - gross.aura, payout, payout - p.collateral, deficit, t);
    st.a = q.newAuraReserve;
    st.s = q.newShareReserve;
    insertPrice.run(st.id, q.priceAfter, sqlTimeMs(t));
    shortStats[kind]++;
  };

  // After any price rise: settle shorts that have lost too much, one at a time, repricing in between.
  const liquidate = (st, t) => {
    for (let p = st.shorts.find((x) => underwater(st, x)); p; p = st.shorts.find((x) => underwater(st, x))) {
      settleShort(p, p.expiresAt <= t ? 'EXPIRED' : 'LIQUIDATED', t);
    }
  };

  // Each step: shorts expire after 48 h, and shorters cover when the price is back at fair value,
  // when they're well up, or when it runs against them.
  const allShorts = () => bots.flatMap((b) => b.shorts);

  // One short trade by bot `b`: cover one of their shorts, or open a new one on the most
  // overpriced of a few memes that catch their eye.
  const shortAction = (b, t, weights, totalWeight, targets) => {
    if (b.shorts.length && (b.shorts.length >= maxOpenShorts(b.shortFrac) || r.next() < 0.45)) {
      // the one that's done best or worst gets attention first
      const scored = b.shorts.map((p) => ({ p, profit: (p.escrow - buybackCost(p.st, p.shares)) / p.collateral }));
      scored.sort((x, y) => Math.abs(y.profit) - Math.abs(x.profit));
      const { p } = r.next() < 0.6 ? scored[0] : r.pick(scored);
      const st = p.st;
      settleShort(p, 'CLOSE', t);
      if (st.shorts.length) liquidate(st, t);
      return true;
    }
    let best = -1;
    let bestGap = Infinity;
    for (let k = 0; k < 3; k++) {
      let roll = r.next() * totalWeight;
      let i = 0;
      while (i < stocks.length - 1 && roll >= weights[i]) roll -= weights[i++];
      const st = stocks[i];
      if ((st.listAt && !st.listed) || isRetired(st.symbol)) continue;
      const gap = Math.log(targets[i] / (st.a / st.s));
      if (gap < bestGap) [best, bestGap] = [i, gap];
    }
    if (best < 0 || b.cash < 500) return false;
    const amount = b.cash * clamp(0.04 * b.size * Math.exp(0.5 * r.normal()), 0.01, 0.25);
    return openShort(b, stocks[best], Math.min(amount, 15_000), t);
  };
  const reviewShorts = (t, targets) => {
    for (const p of allShorts()) {
      // Settling one short can liquidate others on the same meme (see liquidate), so skip any
      // that were already settled since this list was made.
      if (p.settled) continue;
      const st = p.st;
      if (p.expiresAt <= t) {
        settleShort(p, 'EXPIRED', t);
        if (st.shorts.length) liquidate(st, t);
        continue;
      }
      if (r.next() > 0.01 * rhythm(t)) continue; // not looking right now (most covers are their own trades)
      const i = stocks.indexOf(st);
      const gap = Math.log(targets[i] / (st.a / st.s));
      const profit = (p.escrow - buybackCost(st, p.shares)) / p.collateral;
      const stop = p.b.paperHands ? -0.12 : -0.3;
      if ((gap > 0.02 && r.next() < 0.3) || profit > 0.25 || profit < stop) {
        settleShort(p, 'CLOSE', t);
        if (st.shorts.length) liquidate(st, t);
      }
    }
  };

  // A bot lists a meme: the listing pool opens and the listing cost buys the creator's first
  // shares, exactly like createListing() in listing.js.
  const listMeme = (stIdx, st, at) => {
    const cost = config.listingCost;
    const b =
      pickActiveBot((c) => c.cash >= cost * 3 && !c.listedMeme) ??
      active.find((c) => c.leave > at && c.cash >= cost && !c.listedMeme);
    if (!b) return;
    const shares = Math.floor(st.s - (st.a * st.s) / (st.a + cost / (1 + fee)) + 1e-9); // whole shares the cost pays for
    const paid = quoteBuy({ aura_reserve: st.a, share_reserve: st.s }, shares, fee).aura;
    const s1 = st.s - shares;
    b.cash -= paid;
    st.a += paid;
    st.s = s1;
    b.holdings.set(stIdx, { shares, cost: paid, entry: shares * st.startPrice });
    st.holders.push(b);
    insertPrice.run(st.id, st.startPrice, sqlTimeMs(at - 1));
    insertTrade.run(b.id, st.id, 'buy', shares, paid, paid / shares, st.a / st.s, sqlTime(at));
    insertPrice.run(st.id, st.a / st.s, sqlTimeMs(at));
    tradeCount++;
    st.listed = true;
    st.listAt = at;
    st.creator = b;
    st.lockUntil = at + config.creatorLockHours * HOUR;
    b.listedMeme = true;
  };

  let currentT = start;
  for (let step = 0; step < steps; step++) {
    const t = start + step * stepMs;
    currentT = t;
    const x = step / steps;
    while (nextJoin < bots.length && bots[nextJoin].join <= t) active.push(bots[nextJoin++]);
    for (const i of relisted) if (!stocks[i].listed && stocks[i].listAt <= t) listMeme(i, stocks[i], Math.floor(stocks[i].listAt));

    let marketMood = 0;
    let fear = 0;
    for (const m of market) {
      const v = m.shape(t);
      marketMood += m.amp * v;
      if (m.amp < 0) fear += v;
    }

    // Move each stock's "fair price" (its random walk + events) and see how far off the pool is.
    const weights = new Array(stocks.length);
    const gaps = new Array(stocks.length);
    const targets = new Array(stocks.length);
    let totalWeight = 0;
    for (let i = 0; i < stocks.length; i++) {
      const st = stocks[i];
      st.ou += -1.0 * st.ou * dtDays + st.vol * Math.sqrt(dtDays) * r.normal();
      if (st.listAt && !st.listed) {
        weights[i] = 0;
        targets[i] = st.startPrice;
        gaps[i] = 0;
        continue;
      }
      const lt = logTarget(st, x, t, marketMood);
      targets[i] = Math.exp(lt);
      gaps[i] = lt - Math.log(st.a / st.s);
      const w = st.popularity * (1 + 3 * Math.min(st.buzz, 2)) * (1 + 5 * Math.min(Math.abs(gaps[i]), 1));
      weights[i] = w;
      totalWeight += w;
    }

    reviewShorts(t, targets);

    const liveWeight = active.reduce((sum, b) => (b.leave > t ? sum + b.activity : sum), 0);
    const n = r.poisson(ratePerWeightStep * liveWeight * rhythm(t));
    const offsets = Array.from({ length: n }, () => r.next() * stepMs).sort((p, q) => p - q);

    for (const off of offsets) {
      const tt = Math.floor(t + off);
      // Some of the trading is shorting: a bot picked by how active they are, who shorts in
      // their share of trades. The rest picks buyers and sellers the other way round (below).
      if (opts.shortShare > 0) {
        const sb = pickActiveBot(() => true);
        if (sb && r.next() < sb.shortFrac) {
          shortAction(sb, tt, weights, totalWeight, targets);
          continue;
        }
      }
      // which stock gets traded: popular ones, hyped ones, and ones far from fair price
      let roll = r.next() * totalWeight;
      let i = 0;
      while (i < stocks.length - 1 && roll >= weights[i]) roll -= weights[i++];
      const st = stocks[i];
      if (st.listAt && !st.listed) continue;
      const price = st.a / st.s;
      const gap = Math.log(targets[i] / price);
      const k = st.a * st.s;

      if (r.next() < sigmoid(7 * gap + 0.1)) {
        const b = pickActiveBot((c) => c.cash > 50 && r.next() >= c.shortFrac); // short-heavy bots buy less
        if (!b) continue;
        const usual = b.cash * clamp(0.05 * b.size * Math.exp(0.5 * r.normal()), 0.01, 0.7);
        let amount;
        if (gap > 0.01) {
          const toFair = (Math.sqrt(k * targets[i]) - st.a) * (1 + fee);
          amount = Math.min(usual * 2.5, Math.max(toFair * r.uni(0.2, 1.0), usual * 0.2));
        } else {
          amount = usual * 0.25; // a punt against the trend
        }
        buy(b, i, st, amount, tt);
      } else {
        if (!st.holders.length) continue;
        let b = null;
        for (let tries = 0; tries < 10 && !b; tries++) {
          const c = r.pick(st.holders);
          if (c.leave > tt && r.next() >= c.shortFrac) b = c;
        }
        if (!b) continue;
        const held = b.holdings.get(i).shares;
        let shares;
        if (b.paperHands && (fear > 0.3 || gap < -0.25) && r.next() < 0.6) {
          shares = held; // panic sell
        } else if (gap < -0.01) {
          const toFair = Math.sqrt(k / targets[i]) - st.s;
          shares = Math.min(held * r.uni(0.3, 1.0), Math.max(toFair * r.uni(0.2, 1.0), held * 0.1));
        } else {
          shares = held * r.uni(0.05, 0.35); // taking some profit
        }
        sell(b, i, st, shares, tt);
      }
    }
  }

  // ---- save the end state
  const updateStock = db.prepare(
    'UPDATE stocks SET starting_price = ?, aura_reserve = ?, share_reserve = ?, created_at = ? WHERE id = ?',
  );
  const updateListed = db.prepare(`
    UPDATE stocks SET starting_price = ?, aura_reserve = ?, share_reserve = ?, created_at = ?, creator_id = ?, creator_locked_until = ?
    WHERE id = ?`);
  for (const st of stocks) {
    if (!st.listAt) updateStock.run(st.startPrice, st.a, st.s, sqlTime(start), st.id);
    else if (st.listed) {
      updateListed.run(st.startPrice, st.a, st.s, sqlTime(st.listAt), st.creator.id, new Date(st.lockUntil).toISOString(), st.id);
    } else throw new Error(`No bot could list ${st.symbol}`);
  }
  const updateBot = db.prepare('UPDATE users SET aura = ? WHERE id = ?');
  const insertHolding = db.prepare(
    'INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const lastTradeAt = db.prepare('SELECT MAX(created_at) AS at FROM trades WHERE user_id = ? AND stock_id = ?');
  for (const b of bots) {
    updateBot.run(Math.max(0, b.cash), b.id);
    for (const [i, h] of b.holdings) {
      insertHolding.run(b.id, stocks[i].id, h.shares, h.cost, h.entry, lastTradeAt.get(b.id, stocks[i].id).at);
    }
  }

  // Shorts still open: the reserve's losses, expiry warnings, and each meme's settlement budget.
  db.prepare('UPDATE short_reserve SET aura = aura - ? WHERE id = 1').run(reserve.deficits);
  db.prepare("UPDATE short_positions SET warned_at = ? WHERE status = 'OPEN' AND expires_at <= ?").run(end, end + HOUR);
  for (const st of stocks) if (st.shorts.length) liquidateShorts(db, st.id, end);

  // ---- summary
  const ratios = stocks.map((st) => st.a / st.s / st.target).sort((p, q) => p - q);
  const impact = stocks
    .map((st) => {
      const after = st.a + config.startingAura / (1 + fee);
      return (after * after) / (st.a * st.s) / (st.a / st.s) - 1; // price change from a new player's all-in buy
    })
    .sort((p, q) => p - q);
  const mid = (arr) => arr[Math.floor(arr.length / 2)];
  const netWorths = bots
    .map((b) => b.cash + [...b.holdings].reduce((s, [i, h]) => s + h.shares * (stocks[i].a / stocks[i].s), 0))
    .sort((p, q) => p - q);
  return {
    from: new Date(start).toISOString(),
    to: new Date(end).toISOString(),
    bots: bots.length,
    trades: tradeCount,
    shorts: { ...shortStats, open: allShorts().length, reserveLoss: reserve.deficits },
    relisted: relisted.map((i) => ({ symbol: stocks[i].symbol, by: stocks[i].creator?.name, at: new Date(stocks[i].listAt).toISOString() })),
    stocks: stocks.length,
    priceVsRating: { min: ratios[0], median: mid(ratios), max: ratios[ratios.length - 1] },
    within15pct: ratios.filter((x) => Math.abs(x - 1) <= 0.15).length,
    playerAllInMoves: { min: impact[0], median: mid(impact), max: impact[impact.length - 1] },
    botNetWorth: { min: netWorths[0], median: mid(netWorths), max: netWorths[netWorths.length - 1] },
    botAuraLeft: bots.reduce((s, b) => s + b.cash, 0) / (bots.length * startAura),
  };
}

// Wipes market activity so the simulation can run again: trades, holdings, price history,
// reactions, bot accounts, player listings and reports. Real accounts are kept and get their
// starting aura back, and any removed catalogue meme is listed again.
export function resetMarket(db, { keepBots = false } = {}) {
  // Catalogue memes that bots listed in a simulated history go back to being plain catalogue memes.
  db.exec('UPDATE stocks SET creator_id = NULL, creator_locked_until = NULL WHERE creator_id IN (SELECT id FROM users WHERE is_bot = 1)');
  db.exec(`
    DELETE FROM short_trades;
    DELETE FROM short_positions;
    DELETE FROM short_market_risk;
    DELETE FROM reactions;
    DELETE FROM trades;
    DELETE FROM holdings;
    DELETE FROM price_history;
    DELETE FROM stock_reports;
    DELETE FROM delistings;
    UPDATE stocks SET status = 'active', delisted_at = NULL;`);
  if (!keepBots) db.exec('DELETE FROM users WHERE is_bot = 1');
  db.exec('DELETE FROM stocks WHERE creator_id IS NOT NULL');
  db.prepare('UPDATE short_reserve SET aura = ? WHERE id = 1').run(config.shortInitialReserve);
  db.prepare('UPDATE users SET aura = ?, starting_aura = ?').run(config.startingAura, config.startingAura);
}

// Checks that everything agrees: balances and holdings match the trade log, and each pool's
// reserves match its listing plus every trade. Returns a list of problems (empty = all good).
export function verifyMarket(db) {
  const problems = [];
  const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

  // A bot's aura: what it started with, plus sales, minus buys, plus short cash flows
  // (collateral locked when a short opens, payouts when it is covered or settled).
  for (const u of db.prepare(`
      SELECT u.id, u.username, u.aura, COALESCE(u.starting_aura, ${config.startingAura}) AS starting_aura,
        COALESCE(SUM(CASE WHEN t.side = 'sell' THEN t.aura_amount ELSE -t.aura_amount END), 0)
        + (SELECT COALESCE(SUM(st.aura_delta), 0) FROM short_trades st JOIN short_positions sp ON sp.id = st.position_id
           WHERE sp.user_id = u.id) AS flow
      FROM users u LEFT JOIN trades t ON t.user_id = u.id WHERE u.is_bot = 1 GROUP BY u.id`).all()) {
    if (!close(u.aura, u.starting_aura + u.flow)) problems.push(`${u.username}: aura ${u.aura} != ${u.starting_aura + u.flow}`);
  }

  const held = new Map(
    db.prepare('SELECT user_id, stock_id, shares FROM holdings').all().map((h) => [`${h.user_id}:${h.stock_id}`, h.shares]),
  );
  for (const t of db.prepare(`
      SELECT user_id, stock_id, SUM(CASE WHEN side = 'buy' THEN shares ELSE -shares END) AS net
      FROM trades GROUP BY user_id, stock_id`).all()) {
    const key = `${t.user_id}:${t.stock_id}`;
    const h = held.get(key) ?? 0;
    if (!close(h, t.net, 1e-8) && !(Math.abs(t.net) < 1e-6 && h === 0)) problems.push(`holding ${key}: ${h} != ${t.net}`);
    held.delete(key);
  }
  for (const key of held.keys()) problems.push(`holding ${key} has no trades`);

  const shortFlows = new Map(db.prepare(`
    SELECT p.stock_id,
      SUM(CASE WHEN t.kind = 'OPEN' THEN -t.price_per_share * t.shares + t.fee ELSE t.price_per_share * t.shares + t.fee END) AS aura,
      SUM(CASE WHEN t.kind = 'OPEN' THEN -t.shares ELSE t.shares END) AS shares
    FROM short_trades t JOIN short_positions p ON p.id = t.position_id GROUP BY p.stock_id`)
    .all().map((s) => [s.stock_id, s]));
  for (const s of db.prepare(`
      SELECT s.id, s.symbol, s.starting_price, s.aura_reserve, s.share_reserve,
        COALESCE(SUM(CASE WHEN t.side = 'buy' THEN t.aura_amount ELSE -t.aura_amount END), 0) AS auraIn,
        COALESCE(SUM(CASE WHEN t.side = 'buy' THEN t.shares ELSE -t.shares END), 0) AS sharesOut,
        (SELECT price_after FROM trades WHERE stock_id = s.id ORDER BY id DESC LIMIT 1) AS lastTradePrice,
        (SELECT price FROM price_history WHERE stock_id = s.id ORDER BY recorded_at DESC, id DESC LIMIT 1) AS lastHistoryPrice
      FROM stocks s LEFT JOIN trades t ON t.stock_id = s.id GROUP BY s.id`).all()) {
    const flow = shortFlows.get(s.id);
    const listedShares = s.share_reserve + s.sharesOut + (flow?.shares ?? 0);
    const listedAura = s.aura_reserve - s.auraIn - (flow?.aura ?? 0);
    if (!close(listedAura, s.starting_price * listedShares)) problems.push(`${s.symbol}: pool aura does not match listing + trades`);
    const spot = s.aura_reserve / s.share_reserve;
    if (!flow && s.lastTradePrice != null && !close(s.lastTradePrice, spot)) problems.push(`${s.symbol}: last trade price != pool price`);
    if (s.lastHistoryPrice != null && !close(s.lastHistoryPrice, spot)) problems.push(`${s.symbol}: last history price != pool price`);
  }
  return problems;
}

// Real players' net worth at spot prices, for the --advance report.
function netWorths(db) {
  const rows = db.prepare(`
    SELECT u.id, u.username, u.aura + COALESCE(SUM(h.shares * s.aura_reserve / s.share_reserve), 0) AS w
    FROM users u LEFT JOIN holdings h ON h.user_id = u.id LEFT JOIN stocks s ON s.id = h.stock_id
    WHERE u.is_bot = 0 GROUP BY u.id ORDER BY u.username`).all();
  return new Map(rows.map((r) => [r.username, r.w + shortValueOf(db, r.id)]));
}

// ---------------------------------------------------------------- command line

const HELP = `Generate backdated market history (bots trading through the real AMM).

  npm run simulate -- [options]

  --bots N        simulated traders (default ${DEFAULTS.bots})
  --days N        how many days of history (default ${DEFAULTS.days})
  --trades N      roughly how many trades (default ${DEFAULTS.trades})
  --seed N        random seed (default ${DEFAULTS.seed})
  --bot-aura N    each bot's starting aura (default ${DEFAULTS.botAura})
  --relist N      leave out N random catalogue memes and have bots list them, one by one,
                  during the history (they show up on those bots' profiles)
  --short-share F let bots short, using at most this share (0-1) of the short reserve and
                  short-interest caps, like the live bots' BOT_SHORT_SHARE (default 0: no shorts)
  --short-reserve N  set the shared short reserve to N aura first (room for all those shorts)
  --keep-bots     reuse the bot accounts already in the database (same names and ids)
  --reset         wipe trades, holdings, price history and bots first; real users keep
                  their accounts but go back to the starting aura
  --verify        only check that the existing data is consistent
  --advance N     fast-forward an existing market: move every timestamp N days into the
                  past, then let the bots trade from N days ago until now (real players'
                  holdings ride along). --trades and --seed apply; back up the database first

Uses DB_PATH like the server (default ./data/exchange.db).`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--reset') out.reset = true;
    else if (a === '--verify') out.verifyOnly = true;
    else if (a === '--keep-bots') out.keepBots = true;
    else if (a === '--bot-aura') out.botAura = Number(argv[++i]);
    else if (a === '--relist') out.relist = Number(argv[++i]);
    else if (a === '--short-reserve') out.shortReserve = Number(argv[++i]);
    else if (a === '--short-share') {
      out.shortShare = Number(argv[++i]);
      if (!(out.shortShare >= 0 && out.shortShare <= 1)) throw new Error('--short-share takes a number from 0 to 1');
    }
    else if (a === '--advance') out.advance = Number(String(argv[++i]).replace(/d$/, ''));
    else if (['--bots', '--days', '--trades', '--seed'].includes(a)) out[a.slice(2)] = Number(argv[++i]);
    else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    process.exit(0);
  }
  const db = openDb();
  seed(db);
  if (args.verifyOnly) {
    const problems = verifyMarket(db);
    console.log(problems.length ? problems.slice(0, 50).join('\n') : 'All consistent');
    process.exit(problems.length ? 1 : 0);
  }
  if (args.advance) {
    if (!(args.advance > 0 && args.advance <= 60)) throw new Error('--advance takes a number of days from 1 to 60');
    const t0 = Date.now();
    const before = netWorths(db);
    const summary = transaction(db, () => advanceMarket(db, { days: args.advance, trades: args.trades, seed: args.seed }));
    const problems = verifyMarket(db);
    const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
    console.log(`Advanced the market ${args.advance} days: ${summary.trades} bot trades (seed ${summary.seed})`);
    console.log(`  ${summary.from} → ${summary.to}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    console.log(`  price moves: min ${pct(summary.priceMoves.min)}, median ${pct(summary.priceMoves.median)}, max ${pct(summary.priceMoves.max)}`);
    for (const [name, w] of netWorths(db)) {
      const was = before.get(name);
      console.log(`  ${name}: net worth ${Math.round(was).toLocaleString('en-GB')} → ${Math.round(w).toLocaleString('en-GB')} (${pct(w / was - 1)})`);
    }
    console.log(problems.length ? `  CONSISTENCY PROBLEMS:\n${problems.slice(0, 20).join('\n')}` : '  consistency check passed');
    process.exit(problems.length ? 1 : 0);
  }
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM trades').get();
  if (n && !args.reset) {
    console.error(`The market already has ${n} trades. Run with --reset to wipe market activity and start over.`);
    process.exit(1);
  }
  const t0 = Date.now();
  if (args.reset) {
    transaction(db, () => resetMarket(db, { keepBots: args.keepBots }));
    seed(db); // brings back any catalogue meme the reset removed
  }
  const summary = transaction(db, () => simulate(db, args));
  const problems = verifyMarket(db);
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  console.log(`Simulated ${summary.trades} trades by ${summary.bots} bots on ${summary.stocks} stocks`);
  console.log(`  ${summary.from} → ${summary.to}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  console.log(
    `  price / aura rating: min ${summary.priceVsRating.min.toFixed(2)}, median ${summary.priceVsRating.median.toFixed(2)}, max ${summary.priceVsRating.max.toFixed(2)}; ${summary.within15pct} within 15%`,
  );
  console.log(
    `  a new player going all-in (Â${config.startingAura.toLocaleString("en-GB")}) moves a price: min +${pct(summary.playerAllInMoves.min)}, median +${pct(summary.playerAllInMoves.median)}, max +${pct(summary.playerAllInMoves.max)}`,
  );
  console.log(
    `  bot net worth: min ${Math.round(summary.botNetWorth.min)}, median ${Math.round(summary.botNetWorth.median)}, max ${Math.round(summary.botNetWorth.max)}; ${pct(summary.botAuraLeft)} of bot aura unspent`,
  );
  const sh = summary.shorts;
  console.log(`  shorts: ${sh.opened} opened, ${sh.CLOSE} covered, ${sh.EXPIRED} expired, ${sh.LIQUIDATED} liquidated, ${sh.open} still open; reserve lost ${Math.round(sh.reserveLoss)}`);
  for (const l of summary.relisted) console.log(`  ${l.symbol} listed by ${l.by} at ${l.at}`);
  console.log(problems.length ? `  CONSISTENCY PROBLEMS:\n${problems.slice(0, 20).join('\n')}` : '  consistency check passed');
  process.exit(problems.length ? 1 : 0);
}
