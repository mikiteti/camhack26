import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { DECAY_GRACE_MS, poolAt, round, spotPrice, sqlTimestamp } from '../src/amm.js';
import { verifyMarket } from '../src/simulate.js';

const START = config.startingAura;

let db, server, base;

before(async () => {
  db = openDb(':memory:');
  seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

// Tiny client that remembers the session cookie, like a browser would.
function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

test('register gives 1,000,000 aura and logs you in', async () => {
  const api = client();
  const r = await api('POST', '/auth/register', { username: 'doge', password: 'muchsecure' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.aura, 1_000_000);
  assert.equal(r.body.user.password_hash, undefined);
  const me = await api('GET', '/auth/me');
  assert.equal(me.body.user.username, 'doge');
});

test('usernames are unique (case-insensitive)', async () => {
  const r = await client()('POST', '/auth/register', { username: 'DOGE', password: 'whatever1' });
  assert.equal(r.status, 409);
});

test('login, logout and wrong password', async () => {
  const api = client();
  assert.equal((await api('POST', '/auth/login', { username: 'doge', password: 'nope' })).status, 401);
  assert.equal((await api('POST', '/auth/login', { username: 'doge', password: 'muchsecure' })).status, 200);
  assert.equal((await api('GET', '/auth/me')).status, 200);
  await api('POST', '/auth/logout');
  assert.equal((await api('GET', '/auth/me')).status, 401);
});

test('trading moves the price through the AMM', async () => {
  const api = client();
  await api('POST', '/auth/register', { username: 'trader', password: 'stonks123' });
  const before = (await api('GET', '/stocks/WIFI')).body.stock.price;

  const quote = await api('GET', '/stocks/WIFI/quote?side=buy&shares=100');
  const buy = await api('POST', '/stocks/WIFI/buy', { shares: 100 });
  assert.equal(buy.status, 200);
  assert.equal(buy.body.trade.aura, quote.body.quote.aura);
  assert.ok(buy.body.trade.priceAfter > before, 'buying pushes price up');
  assert.equal(buy.body.aura, Math.round((START - buy.body.trade.aura) * 100) / 100);

  const pf = await api('GET', '/portfolio');
  assert.equal(pf.body.holdings[0].symbol, 'WIFI');
  assert.equal(pf.body.holdings[0].shares, 100);

  assert.equal((await api('POST', '/stocks/WIFI/sell', { shares: 101 })).status, 400);
  const sell = await api('POST', '/stocks/WIFI/sell', { shares: 100 });
  assert.equal(sell.status, 200);
  assert.ok(sell.body.trade.priceAfter < buy.body.trade.priceAfter, 'selling pushes price down');
  assert.ok(sell.body.aura < START, 'round trip costs fees');
  assert.equal((await api('GET', '/portfolio')).body.holdings.length, 0);

  const hist = await api('GET', '/stocks/WIFI/history?range=all');
  assert.equal(hist.body.points.length, 3); // listing + buy + sell
  assert.equal((await api('GET', '/trades')).body.trades.length, 2);
});

test('cannot spend more aura than you have, or trade logged out', async () => {
  const api = client();
  await api('POST', '/auth/register', { username: 'broke', password: 'nomoney1' });
  const r = await api('POST', '/stocks/SGMA/buy', { shares: 500000 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Not enough aura/);
  assert.equal((await client()('POST', '/stocks/SGMA/buy', { shares: 1 })).status, 401);
  assert.equal((await api('GET', '/auth/me')).body.user.aura, START, 'failed trade changes nothing');
});

test('stock list and leaderboard', async () => {
  const api = client();
  const list = await api('GET', '/stocks');
  assert.ok(list.body.stocks.length >= 3);
  assert.ok(list.body.stocks.some((s) => s.name === 'Shark Panic Index'));
  const lb = await api('GET', '/leaderboard');
  assert.equal(lb.body.leaderboard[0].rank, 1);
  assert.equal((await api('GET', '/stocks/NOPE')).status, 404);
});

test('inactivity honors grace, accelerated half-life, and floor while preserving k', () => {
  const stock = { aura_reserve: 10_000, share_reserve: 100, starting_price: 100 };
  const halfLife = 5 * 86_400_000 / config.decayAcceleration;
  assert.equal(poolAt(stock, DECAY_GRACE_MS, 0), stock);
  const half = poolAt(stock, DECAY_GRACE_MS + halfLife, 0);
  assert.equal(round(spotPrice(half)), 50);
  assert.equal(round(half.aura_reserve * half.share_reserve), 1_000_000);
  assert.equal(spotPrice(poolAt(stock, DECAY_GRACE_MS + 20 * halfLife, 0)), 1);
  const belowFloor = { ...stock, aura_reserve: 50 };
  assert.equal(poolAt(belowFloor, DECAY_GRACE_MS + halfLife, 0), belowFloor);
});

test('history, quotes, trades and valuations agree after inactivity', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const api = client();
  await api('POST', '/auth/register', { username: 'decaytrader', password: 'stonks123' });
  const { stock: listing } = (await api('GET', '/stocks/WIFI')).body;
  const halfLife = 5 * 86_400_000 / config.decayAcceleration;
  // Advance from the actual trade timestamp, then avoid waiting in real time.
  const firstBuy = (await api('POST', '/stocks/WIFI/buy', { shares: 100 })).body;
  const tradeTime = sqlTimestamp(now);
  now += Math.round(DECAY_GRACE_MS + halfLife);
  const { stock } = (await api('GET', '/stocks/WIFI')).body;
  assert.ok(Math.abs(stock.price - firstBuy.trade.priceAfter / 2) < 0.0001);
  assert.equal(stock.startingPrice, listing.startingPrice);
  const history = (await api('GET', '/stocks/WIFI/history?range=all')).body.points;
  assert.equal(history.at(-1).price, stock.price);
  assert.equal(history.at(-1).time, new Date(now).toISOString());
  assert.ok(history.some((p) => p.time === new Date(tradeTime.replace(' ', 'T') + 'Z').toISOString()
    && p.price === firstBuy.trade.priceAfter));
  const portfolio = (await api('GET', '/portfolio')).body;
  assert.equal(portfolio.holdings[0].price, stock.price);
  const { leaderboard } = (await api('GET', '/leaderboard')).body;
  assert.equal(leaderboard.find((row) => row.username === 'decaytrader').netWorth, portfolio.netWorth);
  const { quote } = (await api('GET', '/stocks/WIFI/quote?side=sell&shares=25')).body;
  assert.equal(quote.priceBefore, stock.price);
  assert.equal(db.prepare('SELECT activity_at FROM stocks_with_activity WHERE symbol = ?').get('WIFI').activity_at, tradeTime);
  const sale = await api('POST', '/stocks/WIFI/sell', { shares: 25 });
  assert.equal(sale.status, 200);
  assert.deepEqual(sale.body.trade, quote);
  now += DECAY_GRACE_MS;
  assert.equal((await api('GET', '/stocks/WIFI')).body.stock.price, quote.priceAfter);
  assert.deepEqual(verifyMarket(db), []);
});
