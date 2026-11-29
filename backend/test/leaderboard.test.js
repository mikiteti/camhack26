import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captchaRequest } from './captcha-fixture.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { simulate } from '../src/simulate.js';
import { leaderboardStats } from '../src/leaderboard.js';
import { config } from '../src/config.js';
import { liquidationValue, spotPrice } from '../src/amm.js';

const START = config.startingAura;
const ago = (db, days) => db.prepare(`SELECT datetime('now', ?) AS t`).get(`-${days} days`).t;

function market() {
  const db = openDb(':memory:');
  seed(db);
  const stock = db.prepare("SELECT * FROM stocks WHERE symbol = 'ORNG'").get();
  const now = spotPrice(stock);
  // ORNG cost half today's price 3 days ago, and 80% of it a day and a half ago.
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)').run(stock.id, now * 0.5, ago(db, 3));
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)').run(stock.id, now * 0.8, ago(db, 1.5));
  // alice joined 10 days ago and bought 100 ORNG 2 days ago at half price.
  const cost = 100 * now * 0.5;
  db.prepare("INSERT INTO users (id, username, password_hash, aura, created_at) VALUES (1, 'alice', 'x', ?, ?)").run(START - cost, ago(db, 10));
  db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis) VALUES (1, ?, 100, ?, ?)').run(stock.id, cost, cost);
  db.prepare(`INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after, created_at)
    VALUES (1, ?, 'buy', 100, ?, ?, ?, ?)`).run(stock.id, cost, now * 0.5, now * 0.5, ago(db, 2));
  // bob is a bot who did nothing; carol joined an hour ago.
  db.prepare("INSERT INTO users (id, username, password_hash, aura, is_bot) VALUES (2, 'bob', 'x', ?, 1)").run(START + 5);
  db.prepare("INSERT INTO users (id, username, password_hash, aura) VALUES (3, 'carol', 'x', ?)").run(START - 10);
  return { db, now, cost };
}

test('net worth changes undo recent trades and use past prices', () => {
  const { db, now, cost } = market();
  const stock = db.prepare("SELECT * FROM stocks WHERE symbol = 'ORNG'").get();
  const k = stock.aura_reserve * stock.share_reserve;
  const sell = (pool) => liquidationValue(pool, 100, config.tradeFee);
  const alice = leaderboardStats(db).find((u) => u.username === 'alice');
  // Holdings count at what they'd sell for now, fee and slippage included.
  const worth = START - cost + sell(stock);
  assert.ok(sell(stock) < 100 * now);
  assert.ok(Math.abs(alice.netWorth - worth) < 0.01);
  // 24h ago she already held the shares, sold into the pool as it was at 80% of today's price.
  const p = now * 0.8;
  const then = START - cost + sell({ aura_reserve: Math.sqrt(k * p), share_reserve: Math.sqrt(k / p) });
  assert.ok(Math.abs(alice.change24h - (worth - then)) < 0.01, `24h ${alice.change24h}`);
  // 7 days ago she had only her starting aura.
  assert.ok(Math.abs(alice.change7d - (worth - START)) < 0.01, `7d ${alice.change7d}`);
  assert.equal(alice.trades, 1);
  assert.equal(alice.bestPick.symbol, 'ORNG');
  assert.ok(Math.abs(alice.bestPick.gainPct - ((sell(stock) - cost) / cost) * 100) < 0.01);
  const carol = leaderboardStats(db).find((u) => u.username === 'carol');
  assert.equal(carol.change24h, -10);
  db.close();
});

test('GET /leaderboard sorts, hides bots by default and marks no one when logged out', async () => {
  const { db } = market();
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const get = async (q) => (await fetch(`http://localhost:${server.address().port}/api/leaderboard${q}`)).json();
  try {
    const plain = await get('');
    assert.deepEqual(plain.leaderboard.map((u) => u.username), ['alice', 'carol']);
    assert.equal(plain.me, null);
    const withBots = await get('?bots=1&sort=trades&order=asc');
    assert.equal(withBots.total, 3);
    assert.equal(withBots.leaderboard.at(-1).username, 'alice');
    // Search keeps each trader's real rank.
    const found = await get('?q=CAR');
    assert.deepEqual(found.leaderboard.map((u) => [u.username, u.rank]), [['carol', 2]]);
    assert.equal(found.total, 1);
    assert.equal((await get('?q=zzz')).total, 0);
    const res = await fetch(`http://localhost:${server.address().port}/api/leaderboard?sort=nope`);
    assert.equal(res.status, 400);
  } finally {
    server.close();
    db.close();
  }
});

test('pumping a pool you own shows no paper gain', async () => {
  const db = openDb(':memory:');
  seed(db);
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}/api`;
  let cookie = '';
  const call = async (method, path, body) => {
    const data = path === '/auth/register' ? captchaRequest(db, body, cookie) : { body, cookie };
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', cookie: data.cookie },
      body: body && JSON.stringify(data.body),
    });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return res.json();
  };
  try {
    await call('POST', '/auth/register', { username: 'pumper', password: 'secret123' });
    const { stock } = await call('GET', '/stocks/ORNG');
    // Spend 90% of the starting aura on one stock, which moves its price a lot.
    const A = stock.auraInPool;
    const S = stock.sharesInPool;
    const shares = Math.floor(S - (A * S) / (A + (START * 0.9) / (1 + config.tradeFee)));
    const buy = await call('POST', '/stocks/ORNG/buy', { shares });
    assert.ok(buy.trade, JSON.stringify(buy));
    const p = await call('GET', '/portfolio');
    const h = p.holdings[0];
    assert.ok(h.value > h.sellValue, 'spot value is above what it would sell for');
    assert.ok(p.netWorth < START, `net worth ${p.netWorth} should not exceed the starting aura`);
    assert.ok(Math.abs(p.netWorth - (p.aura + h.sellValue)) < 0.02);
    const lb = await call('GET', '/leaderboard');
    assert.ok(lb.me.netWorth < START && lb.me.returnPct < 0);
  } finally {
    server.close();
    db.close();
  }
});

test('net worth history starts where the leaderboard change says and ends at net worth now', async () => {
  const { db } = market();
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const get = async (path) => {
    const res = await fetch(`http://localhost:${server.address().port}/api${path}`);
    return { status: res.status, body: await res.json() };
  };
  try {
    const alice = leaderboardStats(db).find((u) => u.username === 'alice');
    const day = (await get('/users/alice/networth?range=24h')).body.points;
    assert.ok(Math.abs(day.at(-1).value - alice.netWorth) < 0.02);
    assert.ok(Math.abs(day.at(-1).value - day[0].value - alice.change24h) < 0.02);
    const week = (await get('/users/alice/networth?range=7d')).body.points;
    assert.equal(week[0].value, START);
    // Carol joined an hour ago and never traded: a flat line.
    const carol = (await get('/users/carol/networth?range=all')).body.points;
    assert.equal(carol[0].value, carol.at(-1).value);

    const profile = (await get('/users/alice')).body;
    assert.equal(profile.portfolio.holdings[0].symbol, 'ORNG');
    assert.equal(profile.trades.length, 1);
    assert.equal(profile.stats.rank, 1);
    assert.equal(profile.stats.buys, 1);
    assert.equal(profile.user.isMe, false);
    assert.equal((await get('/users/nobody')).status, 404);
    assert.equal((await get('/users/alice/networth?range=1y')).status, 400);
  } finally {
    server.close();
    db.close();
  }
});

test('topping up the leaderboard with new trades gives the same stats as a full rebuild', async () => {
  const { db } = market();
  const server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}/api`;
  try {
    leaderboardStats(db); // builds the incremental state
    for (const name of ['dave', 'erin']) {
      const signup = captchaRequest(db, { username: name, password: 'secret123' });
      const res = await fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: signup.cookie },
        body: JSON.stringify(signup.body),
      });
      const cookie = res.headers.get('set-cookie').split(';')[0];
      const trade = (side, symbol, shares) =>
        fetch(`${base}/stocks/${symbol}/${side}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie },
          body: JSON.stringify({ shares }),
        });
      await trade('buy', 'ORNG', 50);
      await trade('buy', 'CAPY', 30);
      await trade('sell', 'ORNG', 50); // sold out of ORNG entirely
    }
    const strip = (rows) => rows.map(({ joinedAt, ...r }) => r).sort((a, b) => a.id - b.id);
    const topped = strip(leaderboardStats(db));
    const rebuilt = strip(leaderboardStats(db, { fresh: true }));
    assert.deepEqual(topped, rebuilt);
    const dave = topped.find((u) => u.username === 'dave');
    assert.equal(dave.trades, 3);
    assert.equal(dave.positions, 1);
  } finally {
    server.close();
    db.close();
  }
});

test('trades sliding out of the 24h and 7d windows are taken off incrementally', (t) => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 80, days: 9, trades: 4_000, seed: 11 });
  const strip = (rows) => rows.map(({ joinedAt, ...r }) => r).sort((a, b) => a.id - b.id);
  const before = strip(leaderboardStats(db)); // builds the running sums now
  // 50 minutes later (under the hourly safety-net rebuild): an hour of trades has left each window.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 50 * 60_000 });
  const slid = strip(leaderboardStats(db));
  assert.notDeepEqual(slid, before);
  assert.deepEqual(slid, strip(leaderboardStats(db, { fresh: true })));
  db.close();
});
