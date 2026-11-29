import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { captchaRequest } from './captcha-fixture.js';
import { openDb } from '../src/db.js';
import { seed, SEED_STOCKS } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { openShort } from '../src/shorts.js';

const START = config.startingAura;

test('seeding refreshes catalogue copy without changing existing market data', () => {
  const db = openDb(':memory:');
  try {
    seed(db);
    const { id } = db.prepare("SELECT id FROM stocks WHERE symbol = 'CAPY'").get();
    db.prepare("UPDATE stocks SET description = 'Old copy', aura_reserve = 12345, share_reserve = 678 WHERE id = ?").run(id);
    db.exec("INSERT INTO users (id, username, password_hash, aura) VALUES (1, 'copytest', 'unused', 321)");
    db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis) VALUES (1, ?, 5, 20)').run(id);
    db.prepare(`
      INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after)
      VALUES (1, ?, 'buy', 5, 20, 4, 5)`).run(id);
    db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, 5)').run(id);
    db.exec(`
      INSERT INTO stocks (symbol, name, description, starting_price, aura_reserve, share_reserve)
      VALUES ('CUSTOM', 'Custom listing', 'Custom text', 1, 10, 10)`);
    const marketState = () => [
      db.prepare('SELECT id, symbol, name, starting_price, aura_reserve, share_reserve, created_at FROM stocks ORDER BY id').all(),
      ...['users', 'holdings', 'trades', 'price_history'].map((table) => db.prepare(`SELECT * FROM ${table}`).all()),
    ];
    const before = marketState();

    assert.equal(seed(db), 0);
    assert.equal(seed(db), 0);
    assert.deepEqual(marketState(), before);
    assert.equal(db.prepare('SELECT description FROM stocks WHERE id = ?').get(id).description,
      SEED_STOCKS.find((stock) => stock.symbol === 'CAPY').description);
    assert.equal(db.prepare("SELECT description FROM stocks WHERE symbol = 'CUSTOM'").get().description, 'Custom text');
  } finally {
    db.close();
  }
});

let db, server, base;

test('reseeding adds missing memes and preserves existing rows, aliases and open positions', () => {
  const existing = openDb(':memory:');
  try {
    seed(existing);
    existing.exec(`
      DELETE FROM stocks WHERE symbol IN ('PORD', 'WCHEW', 'FCAFE', 'LINK');
      UPDATE stocks SET name = 'Coal Mining Theo Von' WHERE symbol = 'THEO';
      INSERT INTO users (id, username, password_hash, aura) VALUES (1, 'longshort', 'unused', 10000);
      INSERT INTO stocks (symbol, name, description, starting_price, aura_reserve, share_reserve, creator_id)
      VALUES ('NIBL', 'L Nibbles!', 'Existing listing', 8, 8000, 1000, 1),
             ('TBL', 'Young Link Looking Over a Table', 'Existing alias', 7, 7000, 1000, 1),
             ('FCAFE', 'Unrelated ticker owner', 'Keep this listing', 6, 6000, 1000, 1);
    `);
    const { id } = existing.prepare("SELECT id FROM stocks WHERE symbol = 'THEO'").get();
    openShort(existing, id, 1, 10, { minEntryPrice: 0, maxCollateral: 10000 });
    const before = Object.fromEntries(['users', 'holdings', 'trades', 'short_positions', 'short_trades', 'short_reserve']
      .map((table) => [table, existing.prepare(`SELECT * FROM ${table}`).all()]));
    const theo = existing.prepare('SELECT * FROM stocks WHERE id = ?').get(id);
    const history = existing.prepare('SELECT * FROM price_history WHERE stock_id = ?').all(id);

    assert.equal(seed(existing), 1);
    assert.equal(seed(existing), 0);
    assert.deepEqual({ ...existing.prepare('SELECT * FROM stocks WHERE id = ?').get(id) }, {
      ...theo, name: 'Smoove Off', description: SEED_STOCKS.find((stock) => stock.symbol === 'THEO').description,
    });
    assert.deepEqual(existing.prepare('SELECT * FROM price_history WHERE stock_id = ?').all(id), history);
    for (const [table, rows] of Object.entries(before)) {
      assert.deepEqual(existing.prepare(`SELECT * FROM ${table}`).all(), rows);
    }
    assert.equal(existing.prepare("SELECT name FROM stocks WHERE symbol = 'NIBL'").get().name, 'L Nibbles!');
    assert.equal(existing.prepare("SELECT description FROM stocks WHERE symbol = 'FCAFE'").get().description, 'Keep this listing');
    assert.equal(existing.prepare("SELECT COUNT(*) AS n FROM stocks WHERE symbol IN ('WCHEW', 'LINK')").get().n, 0);
    const pord = existing.prepare("SELECT id, starting_price, aura_reserve, share_reserve FROM stocks WHERE symbol = 'PORD'").get();
    assert.equal(pord.aura_reserve, pord.starting_price * pord.share_reserve);
    assert.deepEqual(existing.prepare('SELECT price FROM price_history WHERE stock_id = ?').all(pord.id).map((point) => point.price), [pord.starting_price]);
    existing.exec(`
      UPDATE stocks SET name = 'Coal Mining Theo Von' WHERE id = ${id};
      INSERT INTO stocks (symbol, name, starting_price, aura_reserve, share_reserve, creator_id)
      VALUES ('SMOVE', 'Smooth Off', 5, 5000, 1000, 1);
    `);
    assert.equal(seed(existing), 0);
    assert.equal(existing.prepare('SELECT name FROM stocks WHERE id = ?').get(id).name, 'Coal Mining Theo Von');
  } finally {
    existing.close();
  }
});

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
    const data = path === '/auth/register' ? captchaRequest(db, body, cookie) : { body, cookie };
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie: data.cookie },
      body: body ? JSON.stringify(data.body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

test('a new catalogue meme can be traded, shorted and displayed in the portfolio', async () => {
  const api = client();
  assert.equal((await api('POST', '/auth/register', { username: 'pordtrader', password: 'pordsecure' })).status, 201);
  const { body: { stocks } } = await api('GET', '/stocks');
  assert.ok(stocks.some((stock) => stock.symbol === 'PORD' && stock.name === 'Pord'));
  assert.equal((await api('POST', '/stocks/PORD/buy', { shares: 10 })).status, 200);
  assert.equal((await api('POST', '/stocks/PORD/sell', { shares: 2 })).status, 200);
  const { body: { quote } } = await api('GET', '/stocks/PORD/short/quote?shares=5');
  const order = { shares: 5, minEntryPrice: quote.pricePerShare, maxCollateral: quote.aura };
  const short = await api('POST', '/stocks/PORD/short', order);
  assert.equal(short.status, 201);
  const { body: portfolio } = await api('GET', '/portfolio');
  assert.equal(portfolio.holdings.find((holding) => holding.symbol === 'PORD').shares, 8);
  const position = portfolio.shorts.find((p) => p.symbol === 'PORD');
  assert.equal(position.shares, 5);
  assert.equal((await api('POST', `/shorts/${position.id}/close`, { shares: 5, revision: position.revision })).status, 200);
});

test('register gives the starting aura and logs you in', async () => {
  const api = client();
  const r = await api('POST', '/auth/register', { username: 'doge', password: 'muchsecure' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.aura, START);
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
  const before = (await api('GET', '/stocks/OHIO')).body.stock.price;

  const quote = await api('GET', '/stocks/OHIO/quote?side=buy&shares=100');
  const buy = await api('POST', '/stocks/OHIO/buy', { shares: 100 });
  assert.equal(buy.status, 200);
  assert.equal(buy.body.trade.aura, quote.body.quote.aura);
  assert.ok(buy.body.trade.priceAfter > before, 'buying pushes price up');
  assert.equal(buy.body.aura, Math.round((START - buy.body.trade.aura) * 100) / 100);

  const pf = await api('GET', '/portfolio');
  assert.equal(pf.body.holdings[0].symbol, 'OHIO');
  assert.equal(pf.body.holdings[0].shares, 100);

  assert.equal((await api('POST', '/stocks/OHIO/sell', { shares: 101 })).status, 400);
  const sell = await api('POST', '/stocks/OHIO/sell', { shares: 100 });
  assert.equal(sell.status, 200);
  assert.ok(sell.body.trade.priceAfter < buy.body.trade.priceAfter, 'selling pushes price down');
  assert.ok(sell.body.aura < START, 'round trip costs fees');
  assert.equal((await api('GET', '/portfolio')).body.holdings.length, 0);

  const hist = await api('GET', '/stocks/OHIO/history?range=all');
  assert.equal(hist.body.points.length, 3); // listing + buy + sell
  assert.equal((await api('GET', '/trades')).body.trades.length, 2);
});

test('cannot spend more aura than you have, or trade logged out', async () => {
  const api = client();
  await api('POST', '/auth/register', { username: 'broke', password: 'nomoney1' });
  const r = await api('POST', '/stocks/SGMA/buy', { shares: 20000 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Not enough aura/);
  assert.equal((await client()('POST', '/stocks/SGMA/buy', { shares: 1 })).status, 401);
  assert.equal((await api('GET', '/auth/me')).body.user.aura, START, 'failed trade changes nothing');
});

test('stock list and leaderboard', async () => {
  const api = client();
  const list = await api('GET', '/stocks');
  assert.ok(list.body.stocks.length >= 3);
  assert.ok(list.body.stocks.some((s) => s.symbol === 'SKBDI'));
  for (const s of list.body.stocks) assert.ok(Math.abs(s.marketCap - s.price * s.totalShares) < s.marketCap * 1e-4 + 1);
  assert.ok(list.body.stocks.every((s) => s.totalShares >= s.sharesInPool));
  const lb = await api('GET', '/leaderboard');
  assert.equal(lb.body.leaderboard[0].rank, 1);
  assert.equal((await api('GET', '/stocks/NOPE')).status, 404);
});

test('retired stocks stay off the market while existing holders can sell', async () => {
  const api = client();
  const { body: { user } } = await api('POST', '/auth/register', { username: 'legacyholder', password: 'secret123' });
  const { lastInsertRowid: stockId } = db.prepare(`
    INSERT INTO stocks (symbol, name, starting_price, aura_reserve, share_reserve)
    VALUES ('VIBE', 'Vibe Index', 99, 99000, 1000)`).run();
  db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, 99)').run(stockId);
  db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis) VALUES (?, ?, 2, 198, 198)')
    .run(user.id, stockId);

  assert.ok(!(await api('GET', '/stocks')).body.stocks.some((s) => ['VIBE', 'DRIZL', 'LOO'].includes(s.symbol)));
  assert.equal((await api('GET', '/stocks/vibe')).body.stock.delisted, true);
  assert.equal((await api('GET', '/stocks/VIBE/history?range=all')).body.points.length, 1);
  assert.equal((await api('GET', '/stocks/vibe/quote?side=buy&shares=1')).status, 403);
  assert.equal((await api('POST', '/stocks/VIBE/buy', { shares: 1 })).status, 403);
  const portfolio = (await api('GET', '/portfolio')).body;
  assert.equal(portfolio.holdings[0].shares, 2);
  assert.equal(portfolio.aura, START);
  assert.equal((await api('GET', '/stocks/VIBE/quote?side=sell&shares=2')).status, 200);
  const sale = await api('POST', '/stocks/VIBE/sell', { shares: 2 });
  assert.equal(sale.status, 200);
  assert.ok(sale.body.aura > START);
  assert.equal((await api('GET', '/portfolio')).body.holdings.length, 0);
});

test('a fresh position is not shown as a loss just because of the fee', async () => {
  const api = client();
  await api('POST', '/auth/register', { username: 'feecheck', password: 'secret123' });
  await api('POST', '/stocks/ORNG/buy', { shares: 50 });
  await api('POST', '/stocks/ORNG/buy', { shares: 50 });
  const { body } = await api('GET', '/portfolio');
  const h = body.holdings.find((x) => x.symbol === 'ORNG');
  assert.ok(h.profit >= 0, `profit ${h.profit}`);
  assert.ok(h.feesPaid > 0);
  assert.ok(h.avgPaid > h.avgCost);
  await api('POST', '/stocks/ORNG/sell', { shares: 40 });
  const after = (await api('GET', '/portfolio')).body.holdings.find((x) => x.symbol === 'ORNG');
  assert.ok(Math.abs(after.avgCost - h.avgCost) < 1e-3, 'selling keeps the average entry price');
});

test('buying by aura amount buys the nearest whole number of shares, and one trade is capped at 5% of the pool', async () => {
  const api = client();
  await api('POST', '/auth/register', { username: 'spender', password: 'secret123' });
  const q = await api('GET', '/stocks/SGMA/quote?side=buy&aura=1000');
  assert.equal(q.status, 200);
  const half = q.body.quote.pricePerShare / 2;
  assert.ok(Number.isInteger(q.body.quote.shares), `${q.body.quote.shares} shares`);
  assert.ok(Math.abs(q.body.quote.aura - 1000) <= half + 0.01, `quote costs ${q.body.quote.aura}`);
  const r = await api('POST', '/stocks/SGMA/buy', { aura: 1000 });
  assert.equal(r.status, 200);
  assert.equal(r.body.trade.shares, q.body.quote.shares);
  const me = (await api('GET', '/auth/me')).body.user;
  assert.ok(Math.abs(START - me.aura - 1000) <= half + 0.01);
  assert.equal((await api('POST', '/stocks/SGMA/buy', { shares: 1.5 })).status, 400);
  assert.equal((await api('POST', '/stocks/SGMA/buy', { aura: -5 })).status, 400);

  const { stock } = (await api('GET', '/stocks/SGMA')).body;
  const tooBig = await api('POST', '/stocks/SGMA/buy', { shares: stock.maxTradeShares + 1 });
  assert.equal(tooBig.status, 400);
  assert.match(tooBig.body.error, /at most 5% of the pool/);
});

test('dumping by aura amount sells the nearest whole number of shares, and a near-total dump leaves no dust', async () => {
  const api = client();
  await api('POST', '/auth/register', { username: 'dumper', password: 'secret123' });
  await api('POST', '/stocks/SGMA/buy', { aura: 5000 });
  const owned = () => api('GET', '/portfolio').then((r) => r.body.holdings.find((h) => h.symbol === 'SGMA'));

  const q = await api('GET', '/stocks/SGMA/quote?side=sell&aura=1000');
  assert.equal(q.status, 200);
  const half = q.body.quote.pricePerShare / 2;
  assert.ok(Number.isInteger(q.body.quote.shares));
  assert.ok(Math.abs(q.body.quote.aura - 1000) <= half + 0.01, `quote pays ${q.body.quote.aura}`);
  const before = (await api('GET', '/auth/me')).body.user.aura;
  const r = await api('POST', '/stocks/SGMA/sell', { aura: 1000 });
  assert.equal(r.status, 200);
  assert.ok(Math.abs(r.body.aura - before - 1000) <= half + 0.01);

  // Asking for more than the position pays is refused.
  const { sellValue } = await owned();
  assert.equal((await api('POST', '/stocks/SGMA/sell', { aura: sellValue + 5 * q.body.quote.pricePerShare })).status, 400);
  // Asking for (just under) everything sells everything.
  assert.equal((await api('POST', '/stocks/SGMA/sell', { aura: sellValue - 0.005 })).status, 200);
  assert.equal(await owned(), undefined);
});
