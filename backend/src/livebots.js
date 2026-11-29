// Live bots: the existing simulated traders keep trading in real time, next to real players.
//
// Start it next to the server (same database) and leave it running:
//   npm run bots -- --tps 0.5        or        BOT_TPS=0.5 npm run bots
//
// --tps sets how many trades per second all the bots make together, averaged over a day. The bots
// try to behave like people rather than a metronome:
//   - They come online in sessions: open the app, look around for a few seconds, make one to a
//     handful of trades with some thinking time in between, then leave for a while.
//   - Busy evenings, quiet nights and slightly busier weekends (UK time), like the simulation.
//     The --tps figure is the daily average; --flat keeps it constant instead.
//   - Each bot has a personality that stays the same between restarts: how often it trades, how
//     big it goes, a few favourite memes, paper hands or diamond hands, and a style (buys
//     what looks cheap, chases what's moving, or just yolos).
//   - Round numbers: people buy "Â5,000 worth" or sell half, not 3,817.2291 aura.
//   - Each meme's "fair price" wanders around its aura rating, with hype spikes, panic sells and
//     market-wide moods, and the bots trade towards it, so prices keep moving but stay sane.
// Every trade goes through the same code as a player's trade (src/trade.js), in its own
// transaction, re-reading the pool and the bot's balance first, so it never fights real players.

import { config } from './config.js';
import { openDb, transaction } from './db.js';
import { SEED_STOCKS } from './seed.js';
import { sharesForAura, round } from './amm.js';
import { isRetired } from './retiredStocks.js';
import { buyShares, sellShares, maxTradeShares } from './trade.js';

export const LIVE_DEFAULTS = {
  tps: 0.2, // trades per second across all bots, as a daily average
  flat: false, // true: same rate all day instead of following the daily rhythm
  seed: undefined, // random seed for the market's moods (bot personalities never change)
  tradesPerSession: 3, // average trades a bot makes each time it comes online
  thinkSeconds: 20, // average pause between a bot's trades within a session
  log: console.log,
  verbose: false, // log every trade
  statsSeconds: 60, // how often to print a summary line (0 = never)
};

export const MAX_TPS = 200;
const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------- helpers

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
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const exp = (mean) => -Math.log(1 - next()) * mean;
  const pick = (arr) => arr[Math.floor(next() * arr.length)];
  return { next, uni, normal, exp, pick };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const floor4 = (n) => Math.floor(n * 10_000 + 1e-7) / 10_000;
const price = (st) => st.aura_reserve / st.share_reserve;

// A spike: ramps up over `rise` ms, then decays with half-life `half` ms.
function pulse(at, rise, half) {
  return (t) => {
    if (t < at) return 0;
    if (t < at + rise) return (t - at) / rise;
    return Math.pow(0.5, (t - at - rise) / half);
  };
}

// Share of trading at each UTC hour (UK evenings are busiest), same curve as the simulation.
const HOURLY = [
  0.55, 0.35, 0.22, 0.15, 0.12, 0.14, 0.25, 0.45, 0.7, 0.8, 0.85, 0.9, 1.0, 0.95, 0.9, 0.9, 1.0, 1.15, 1.3,
  1.45, 1.55, 1.5, 1.25, 0.9,
];
const WEEK_MEAN = (HOURLY.reduce((s, x) => s + x, 0) / 24) * ((5 + 2 * 1.15) / 7);
// How busy it is at `ms` relative to the weekly average (1 = average), smoothed between hours.
export function rhythm(ms) {
  const d = new Date(ms);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  const lo = Math.floor(h);
  const f = h - lo;
  const v = HOURLY[lo % 24] * (1 - f) + HOURLY[(lo + 1) % 24] * f;
  const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
  return (v * (weekend ? 1.15 : 1)) / WEEK_MEAN;
}

// People like round numbers: 4,300 -> 4,000 or 5,000; 0.37 of a holding -> a quarter or a half.
function niceAmount(r, x) {
  if (x < 20) return Math.floor(x);
  if (r.next() < 0.25) return Math.floor(x); // some people type exact amounts
  const mag = Math.pow(10, Math.floor(Math.log10(x)));
  const steps = r.next() < 0.5 ? [1, 2, 2.5, 5, 10] : [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10];
  let best = steps[0] * mag;
  for (const s of steps) if (Math.abs(s * mag - x) < Math.abs(best - x)) best = s * mag;
  return best;
}
const NICE_FRACTIONS = [0.1, 0.2, 0.25, 0.25, 0.33, 0.5, 0.5, 0.5, 1];

// A min-heap of { at, fn } events.
class Queue {
  items = [];
  push(at, fn) {
    const a = this.items;
    a.push({ at, fn });
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p].at <= a[i].at) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  peek() {
    return this.items[0];
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].at < a[m].at) m = l;
        if (r < a.length && a[r].at < a[m].at) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// ---------------------------------------------------------------- the live market

// Sets up the bots and returns a scheduler. `runDue(now)` runs everything due by `now` (ms);
// `nextAt()` says when the next thing is due. The command line below drives it with real time;
// tests drive it with a fake clock.
export function createLiveBots(db, options = {}) {
  const opts = { ...LIVE_DEFAULTS, ...options };
  if (!(opts.tps > 0 && opts.tps <= MAX_TPS)) throw new Error(`tps must be between 0 and ${MAX_TPS}`);
  const seedNum = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const r = rng(seedNum);
  const log = opts.log;
  const fee = config.tradeFee;

  // ---- bots, each with a personality fixed by its id
  const bots = db
    .prepare('SELECT id, username FROM users WHERE is_bot = 1 ORDER BY id')
    .all()
    .map((u) => {
      const p = rng(0x5eed ^ Math.imul(u.id, 2654435761));
      const lurker = p.next() < 0.2;
      const styleRoll = p.next();
      return {
        id: u.id,
        name: u.username,
        activity: Math.exp(p.normal() * 0.8) * (lurker ? 0.15 : 1), // a few people trade a lot
        size: p.next() < 0.03 ? p.uni(2, 4) : Math.exp(p.normal() * 0.5), // whales go big
        paperHands: p.next() < 0.3, // sells everything when things look scary
        style: styleRoll < 0.55 ? 'value' : styleRoll < 0.8 ? 'momentum' : 'yolo',
        favouriteSeeds: [p.next(), p.next(), p.next(), p.next(), p.next()].slice(0, 2 + Math.floor(p.next() * 4)),
        favourites: [],
        online: false,
      };
    });
  if (!bots.length) throw new Error('There are no bots yet. Run `npm run simulate` first to create them.');
  const cumActivity = [];
  let activitySum = 0;
  for (const b of bots) cumActivity.push((activitySum += b.activity));
  const pickBot = () => {
    const x = r.next() * activitySum;
    let lo = 0;
    let hi = bots.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumActivity[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return bots[lo];
  };

  // Each trade keeps a bot online for about `think` seconds, so about tps x think bots are online
  // at once. Shorten the pauses if that would need more than half the bots.
  const tradesPerSession = Math.max(1, opts.tradesPerSession);
  const think = Math.min(opts.thinkSeconds, (0.5 * bots.length) / (opts.tps * 1.6)) * SEC;

  // ---- stocks and their fair prices
  const ratings = new Map(SEED_STOCKS.map((s) => [s.symbol.toUpperCase(), s.aura]));
  const stocks = new Map(); // id -> state
  let stockList = [];
  const selectStocks = db.prepare('SELECT id, symbol, status, aura_reserve, share_reserve FROM stocks ORDER BY id');
  let lastFavouriteCount = 0;
  const refreshStocks = () => {
    const seen = new Set();
    for (const row of selectStocks.all()) {
      seen.add(row.id);
      let st = stocks.get(row.id);
      if (!st) {
        const p = price(row);
        // Player-listed memes have no rating: their fair price starts wherever they trade now.
        const rating = ratings.get(row.symbol.toUpperCase()) ?? p;
        st = {
          id: row.id,
          symbol: row.symbol,
          rating,
          ou: Math.log(p / rating), // fair price starts where the market is and drifts back to the rating
          vol: r.uni(0.04, 0.12) * (rating < 15 ? 1.3 : 1), // per sqrt(day), in log price
          beta: r.uni(0.5, 1.5),
          popularity: (0.2 + Math.pow(Math.max(rating, 1) / 50, 0.7)) * r.uni(0.5, 1.6),
          events: [],
          buzz: 0,
          target: p,
          recent: [], // prices sampled once a minute, for the momentum crowd
        };
        stocks.set(row.id, st);
      }
      st.status = row.status;
      st.retired = isRetired(row.symbol);
      st.price = price(row);
      st.recent.push(st.price);
      if (st.recent.length > 31) st.recent.shift();
    }
    for (const id of stocks.keys()) if (!seen.has(id)) stocks.delete(id);
    stockList = [...stocks.values()].filter((st) => st.status !== 'delisted');
    // Favourite memes: a few popular ones per bot, picked once the catalogue is known.
    if (!bots[0].favourites.length || stocks.size !== lastFavouriteCount) {
      const byPopularity = [...stockList].sort((a, b) => b.popularity - a.popularity);
      for (const b of bots) {
        b.favourites = b.favouriteSeeds.map((u) => byPopularity[Math.floor(Math.pow(u, 2) * byPopularity.length)]?.id).filter(Boolean);
      }
      lastFavouriteCount = stocks.size;
    }
  };

  // Market-wide moods (crashes and rallies) and per-meme hype and panic, arriving at random.
  const moods = [];
  let mood = 0;
  let fear = 0;
  let lastMarketTick = 0;
  let totalWeight = 0;
  const marketTick = (now) => {
    const dtDays = lastMarketTick ? (now - lastMarketTick) / DAY : 0;
    lastMarketTick = now;
    if (r.next() < dtDays / 5) moods.push({ amp: -r.uni(0.05, 0.2), shape: pulse(now, 2 * HOUR, r.uni(12, 36) * HOUR), until: now + 10 * DAY });
    if (r.next() < dtDays / 5) moods.push({ amp: r.uni(0.05, 0.15), shape: pulse(now, 6 * HOUR, r.uni(24, 48) * HOUR), until: now + 12 * DAY });
    mood = 0;
    fear = 0;
    for (let i = moods.length - 1; i >= 0; i--) {
      if (moods[i].until < now) moods.splice(i, 1);
      else {
        const v = moods[i].shape(now);
        mood += moods[i].amp * v;
        if (moods[i].amp < 0) fear += v;
      }
    }
    totalWeight = 0;
    for (const st of stockList) {
      if (r.next() < 0.19 * dtDays) st.events.push({ amp: r.uni(0.08, 0.35), shape: pulse(now, r.uni(1, 6) * HOUR, r.uni(8, 30) * HOUR), until: now + 8 * DAY });
      if (r.next() < 0.13 * dtDays) st.events.push({ amp: -r.uni(0.08, 0.3), shape: pulse(now, r.uni(0.3, 2) * HOUR, r.uni(6, 24) * HOUR), until: now + 6 * DAY });
      st.ou += -0.25 * st.ou * dtDays + st.vol * Math.sqrt(dtDays) * r.normal(); // slow pull back to the rating
      let ev = 0;
      let buzz = 0;
      for (let i = st.events.length - 1; i >= 0; i--) {
        const e = st.events[i];
        if (e.until < now) st.events.splice(i, 1);
        else {
          const v = e.shape(now);
          ev += e.amp * v;
          buzz += v;
        }
      }
      st.buzz = buzz;
      st.target = st.rating * Math.exp(st.ou + ev + st.beta * mood);
      const gap = Math.log(st.target / st.price);
      // Attention: popular memes, hyped memes and memes far from their fair price get looked at.
      st.weight = st.popularity * (1 + 3 * Math.min(buzz, 2)) * (1 + 5 * Math.min(Math.abs(gap), 1));
      totalWeight += st.weight;
    }
  };
  const pickByAttention = () => {
    let roll = r.next() * totalWeight;
    for (const st of stockList) if ((roll -= st.weight) < 0) return st;
    return stockList[stockList.length - 1];
  };

  // ---- one bot doing one thing
  const getStock = db.prepare('SELECT id, symbol, status, aura_reserve, share_reserve FROM stocks WHERE id = ?');
  const getAura = db.prepare('SELECT aura FROM users WHERE id = ?');
  const getHoldings = db.prepare('SELECT stock_id, shares FROM holdings WHERE user_id = ? AND shares > 0');

  const stats = { trades: 0, buys: 0, sells: 0, volume: 0, failed: 0, sessions: 0, online: 0 };
  let window = { trades: 0, buys: 0, sells: 0, volume: 0, since: 0 };

  // Tries to make one trade; returns true if it did. Runs inside its own transaction.
  const act = (b) => {
    const cash = getAura.get(b.id)?.aura ?? 0;
    const holdings = getHoldings.all(b.id).filter((h) => stocks.has(h.stock_id) && stocks.get(h.stock_id).status !== 'delisted');
    let worth = cash;
    for (const h of holdings) worth += h.shares * stocks.get(h.stock_id).price;

    // What catches their eye: their own bags, their favourite memes, or whatever's buzzing.
    const roll = r.next();
    let st;
    if (holdings.length && roll < 0.35) st = stocks.get(r.pick(holdings).stock_id);
    else if (roll < 0.6 && b.favourites.length) st = stocks.get(r.pick(b.favourites));
    else st = pickByAttention();
    if (!st || st.status === 'delisted') return false;

    const pool = getStock.get(st.id);
    if (!pool || pool.status === 'delisted') return false;
    const p = price(pool);
    st.price = p;
    const gap = Math.log(st.target / p);
    const past = st.recent[Math.max(0, st.recent.length - 1 - Math.floor(r.uni(5, 30)))] ?? p;
    const trend = Math.log(p / past);
    const held = holdings.find((h) => h.stock_id === st.id)?.shares ?? 0;

    let signal;
    if (b.style === 'value') signal = 7 * gap;
    else if (b.style === 'momentum') signal = 3 * gap + 25 * trend;
    else signal = 2 * gap + r.normal();
    const cashShare = worth > 0 ? cash / worth : 0;
    signal += cashShare < 0.1 ? -1.5 : cashShare > 0.8 ? 0.2 : 0; // broke people sell, flush people buy a bit more

    if (r.next() < sigmoid(signal + 0.1)) {
      if (st.retired || cash < 50) return false;
      const usual = cash * clamp(0.05 * b.size * Math.exp(0.5 * r.normal()), 0.01, 0.7);
      let amount = usual;
      if (b.style === 'value') {
        const toFair = (Math.sqrt(pool.aura_reserve * pool.share_reserve * st.target) - pool.aura_reserve) * (1 + fee);
        amount = gap > 0.01 ? Math.min(usual * 2.5, Math.max(toFair * r.uni(0.2, 1.0), usual * 0.2)) : usual * 0.25;
      } else if (b.style === 'yolo') amount = usual * r.uni(0.3, 1.5);
      amount = Math.min(niceAmount(r, amount), cash);
      if (amount < 10) return false;
      const shares = Math.min(sharesForAura(pool, amount, fee), maxTradeShares(pool));
      if (!(shares >= 0.0001)) return false;
      const { q } = buyShares(db, b.id, pool, shares);
      note(b, st, q);
      return true;
    }

    if (!held) return false;
    let shares;
    if (b.paperHands && (fear > 0.3 || gap < -0.25 || trend < -0.1) && r.next() < 0.6) shares = held; // panic sell
    else if (b.style === 'value' && gap < -0.01) {
      const toFair = Math.sqrt((pool.aura_reserve * pool.share_reserve) / st.target) - pool.share_reserve;
      shares = Math.min(held * r.uni(0.3, 1.0), Math.max(toFair * r.uni(0.2, 1.0), held * 0.1));
    } else shares = held * (r.next() < 0.6 ? r.pick(NICE_FRACTIONS) : r.uni(0.05, 0.4)); // taking some profit
    if (r.next() < 0.5 && shares < held * 0.98) shares = Math.max(niceAmount(r, shares), Math.min(1, held)); // "sell 50"
    shares = shares >= held * 0.98 ? held : floor4(shares);
    shares = Math.min(shares, maxTradeShares(pool));
    if (shares < 0.0001 || shares * p < 5) return false; // nobody bothers selling crumbs
    const { q } = sellShares(db, b.id, pool, shares);
    note(b, st, q);
    return true;
  };

  const note = (b, st, q) => {
    st.price = q.priceAfter;
    stats.trades++;
    window.trades++;
    stats[q.side === 'buy' ? 'buys' : 'sells']++;
    window[q.side === 'buy' ? 'buys' : 'sells']++;
    stats.volume += q.aura;
    window.volume += q.aura;
    if (opts.verbose) {
      log(`${b.name} ${q.side === 'buy' ? 'bought' : 'sold'} ${round(q.shares)} ${st.symbol} for Â${round(q.aura, 2)} (price → ${round(q.priceAfter)})`);
    }
  };

  // A trade attempt: a person who opens a meme and changes their mind just looks at another one.
  const tryTrade = (b) => {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        if (transaction(db, () => act(b))) return true;
      } catch (err) {
        stats.failed++;
        if (err.code === 'ERR_SQLITE_ERROR' && /locked|busy/i.test(err.message)) return false; // try again next time
        if (err.status !== 400 && err.status !== 410) log(`trade by ${b.name} failed: ${err.message}`);
      }
    }
    return false;
  };

  // ---- the schedule
  const queue = new Queue();
  // Keeps the real rate on target: if bots keep skipping trades, sessions get a little more frequent.
  let correction = 1;
  let expected = 0;
  let actual = 0;
  const rateAt = (now) => opts.tps * (opts.flat ? 1 : rhythm(now));

  const scheduleSession = (now) => {
    const sessionRate = (rateAt(now) * correction) / tradesPerSession; // sessions per second
    queue.push(now + r.exp(1000 / sessionRate), startSession);
  };
  const startSession = (now) => {
    scheduleSession(now);
    joinSession(now, r.uni(3, 25) * SEC); // opens the app and has a look first
  };
  const joinSession = (now, firstDelay) => {
    let b = null;
    for (let tries = 0; tries < 20 && !b; tries++) {
      const c = pickBot();
      if (!c.online) b = c;
    }
    if (!b) return;
    b.online = true;
    stats.sessions++;
    stats.online++;
    // How many trades this time: usually a couple, sometimes a long session.
    b.left = 1 + Math.round(r.exp(tradesPerSession - 1));
    queue.push(now + firstDelay, (t) => sessionStep(b, t));
  };
  const sessionStep = (b, now) => {
    if (tryTrade(b)) actual++;
    b.left--;
    if (b.left > 0 && !stopped) {
      // Thinking time: mostly a few seconds to a minute, now and then much longer.
      queue.push(now + think * Math.exp(0.8 * r.normal() - 0.32), (t) => sessionStep(b, t));
    } else {
      b.online = false;
      stats.online--;
    }
  };

  let lastStats = 0;
  const everyFiveSeconds = (now) => {
    queue.push(now + 5 * SEC, everyFiveSeconds);
    marketTick(now);
    // Compare with what we wanted over roughly the last ten minutes.
    const decay = Math.exp(-5 / 600);
    expected = expected * decay + rateAt(now) * 5;
    actual *= decay;
    if (expected > 20) correction = clamp(correction * Math.pow(clamp(expected / Math.max(actual, 1), 0.5, 2), 0.05), 0.5, 3);
    if (opts.statsSeconds && now - lastStats >= opts.statsSeconds * SEC) {
      const secs = (now - window.since) / SEC;
      log(
        `${new Date(now).toISOString().slice(0, 19).replace('T', ' ')}  ${window.trades} trades in ${Math.round(secs)}s ` +
          `(${(window.trades / secs).toFixed(2)}/s, aiming for ${rateAt(now).toFixed(2)}/s), ` +
          `${window.buys} buys / ${window.sells} sells, Â${Math.round(window.volume).toLocaleString('en-GB')} traded, ${stats.online} bots online`,
      );
      lastStats = now;
      window = { trades: 0, buys: 0, sells: 0, volume: 0, since: now };
    }
  };
  const everyMinute = (now) => {
    queue.push(now + MIN, everyMinute);
    refreshStocks(); // new listings, removed memes, and prices moved by real players
  };

  let stopped = false;
  let started = false;
  const start = (now) => {
    started = true;
    refreshStocks();
    lastMarketTick = now;
    marketTick(now);
    window.since = now;
    lastStats = now;
    queue.push(now + MIN, everyMinute);
    queue.push(now + 5 * SEC, everyFiveSeconds);
    scheduleSession(now);
    // Start as if the bots had been at it for a while: some are already mid-session.
    const sessionRate = rateAt(now) / tradesPerSession;
    const warm = Math.round(sessionRate * (14 + (think / SEC) * (tradesPerSession - 1)));
    for (let i = 0; i < warm; i++) joinSession(now, r.uni(0, think));
    log(
      `Live bots: ${bots.length} bots trading ${stockList.length} memes at ${opts.tps} trades/s ` +
        `${opts.flat ? '(flat)' : '(daily average; busier evenings, quieter nights)'}, seed ${seedNum}`,
    );
  };

  return {
    seed: seedNum,
    stats,
    bots: bots.length,
    // Runs everything that is due by `now`.
    runDue(now) {
      if (!started) start(now);
      while (!stopped && queue.peek() && queue.peek().at <= now) {
        const { at, fn } = queue.pop();
        fn(at);
      }
    },
    nextAt: () => queue.peek()?.at ?? Infinity,
    // Each meme's price, fair price and aura rating right now (for tests and debugging).
    market: () => stockList.map((st) => ({ symbol: st.symbol, price: st.price, target: st.target, rating: st.rating })),
    stop() {
      stopped = true;
    },
  };
}

// ---------------------------------------------------------------- command line

const HELP = `Keep the bots trading in real time, like people, next to real players.

  npm run bots -- --tps 0.5 [options]
  BOT_TPS=0.5 npm run bots

  --tps N        trades per second across all bots together, as a daily average
                 (default: BOT_TPS, else ${LIVE_DEFAULTS.tps}; 1 = 86,400 trades a day). Max ${MAX_TPS}.
  --flat         same rate all day instead of busier evenings and quieter nights
  --seed N       random seed for the market's moods (bots' personalities never change)
  --verbose      log every trade
  --quiet        no summary line every minute

Uses DB_PATH like the server (default ./data/exchange.db), so run it against the same
database the server uses. Needs bots: run \`npm run simulate\` once first. Stop with Ctrl+C.`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--flat') out.flat = true;
    else if (a === '--verbose') out.verbose = true;
    else if (a === '--quiet') out.statsSeconds = 0;
    else if (a === '--tps' || a === '--seed') out[a.slice(2)] = Number(argv[++i]);
    else if (a.startsWith('--tps=')) out.tps = Number(a.slice(6));
    else throw new Error(`Unknown option ${a}. Try --help.`);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    process.exit(0);
  }
  args.tps ??= process.env.BOT_TPS != null && process.env.BOT_TPS !== '' ? Number(process.env.BOT_TPS) : LIVE_DEFAULTS.tps;
  if (process.env.BOT_FLAT === 'true') args.flat = true;
  if (!(args.tps > 0 && args.tps <= MAX_TPS)) {
    console.error(`--tps must be a number above 0 and at most ${MAX_TPS} (got ${args.tps})`);
    process.exit(1);
  }
  const db = openDb();
  let live;
  try {
    live = createLiveBots(db, args);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  let timer;
  const loop = () => {
    live.runDue(Date.now());
    timer = setTimeout(loop, clamp(live.nextAt() - Date.now(), 0, 1000));
  };
  loop();
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      live.stop();
      clearTimeout(timer);
      const s = live.stats;
      console.log(`Stopping: ${s.trades} bot trades this run (${s.buys} buys, ${s.sells} sells), Â${Math.round(s.volume).toLocaleString('en-GB')} traded`);
      db.close();
      process.exit(0);
    });
  }
}
