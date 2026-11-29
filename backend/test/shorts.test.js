import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { quoteBuy, quoteSell, spotPrice } from '../src/amm.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { openDb, transaction } from '../src/db.js';
import { delistStock } from '../src/delist.js';
import { leaderboardStats } from '../src/leaderboard.js';
import { netWorthHistory } from '../src/networth.js';
import { portfolioOf } from '../src/routes/portfolio.js';
import { verifyMarket } from '../src/simulate.js';
import {
  closeShort, liquidateShorts, moveMarket, openShort, previewShort, runShortMaintenance, startShortMaintenance,
} from '../src/shorts.js';

const HOUR = 3_600_000;
const START = 100_000;
const equal = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const pool = (db) => db.prepare('SELECT * FROM stocks WHERE id = 1').get();
const position = (db, id) => db.prepare('SELECT * FROM short_positions WHERE id = ?').get(id);
const aura = (db, id) => db.prepare('SELECT aura FROM users WHERE id = ?').get(id).aura;
const reserve = (db) => db.prepare('SELECT aura FROM short_reserve').get().aura;
const ledger = (db) => db.prepare('SELECT * FROM short_trades ORDER BY id').all();
const conserved = (db) => db.prepare(`SELECT (SELECT SUM(aura) FROM users) +
  (SELECT SUM(aura_reserve) FROM stocks) + (SELECT aura FROM short_reserve) +
  (SELECT COALESCE(SUM(collateral + escrow), 0) FROM short_positions) AS total`).get().total;
const accept = { minEntryPrice: 0, maxCollateral: Infinity };
const open = (db, shares = 40, user = 1, now) => openShort(db, 1, user, shares, accept, now).id;

function fixture(t, dbPath = ':memory:') {
  const db = openDb(dbPath);
  t?.after(() => db.close());
  db.exec(`INSERT INTO users (id, username, password_hash, aura, starting_aura, created_at)
    VALUES (1, 'shorter', 'unused', ${START}, ${START}, datetime('now', '-10 days')),
           (2, 'counterparty', 'unused', ${START}, ${START}, datetime('now', '-10 days'));
    INSERT INTO stocks (id, symbol, name, starting_price, aura_reserve, share_reserve)
    VALUES (1, 'TEST', 'Test meme', 10, 10000, 1000);
    INSERT INTO users (id, username, password_hash, aura, starting_aura)
    VALUES (3, 'third', 'unused', ${START}, ${START});`);
  return db;
}

function ordinaryTrade(db, side, shares, user = 2) {
  return transaction(db, () => {
    const q = (side === 'buy' ? quoteBuy : quoteSell)(pool(db), shares, config.tradeFee);
    db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?').run(side === 'buy' ? -q.aura : q.aura, user);
    moveMarket(db, 1, q);
    liquidateShorts(db, 1, Date.now());
    return q;
  });
}

test('short opening and buyback follow the ordinary execution curve without round-trip profit', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  const initial = pool(db);
  const quote = previewShort(db, initial, 1, 40);
  const sell = quoteSell(initial, 40, config.tradeFee);
  const id = open(db);
  const p = position(db, id);
  equal(quote.pricePerShare, quoteSell(initial, 40).pricePerShare);
  equal(aura(db, 1), START - p.collateral);
  equal(p.collateral, p.entry_price * p.shares);
  equal(p.escrow, sell.aura);
  equal(spotPrice(pool(db)), sell.priceAfter);
  assert.ok(sell.priceAfter < quote.pricePerShare && quote.pricePerShare < spotPrice(initial));
  const buy = quoteBuy(pool(db), 40, config.tradeFee);
  const result = closeShort(db, id, 1, 40, 0);
  equal(result.pnl, sell.aura - buy.aura);
  assert.ok(result.pnl <= 0);
  equal(spotPrice(pool(db)), buy.priceAfter);
  equal(ledger(db)[1].price_per_share * 40 + ledger(db)[1].fee, buy.aura);
  assert.deepEqual(verifyMarket(db), []);
  equal(conserved(db), before);
});

test('falling prices produce a profit, rising prices produce a loss, and normal trades conserve aura', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  let id = open(db);
  ordinaryTrade(db, 'sell', 80);
  const expected = position(db, id).escrow - quoteBuy(pool(db), 40, config.tradeFee).aura;
  const profit = closeShort(db, id, 1, 40, 0).pnl;
  equal(profit, expected);
  assert.ok(profit > 0);
  id = open(db);
  ordinaryTrade(db, 'buy', 100);
  const loss = closeShort(db, id, 1, 40, 0).pnl;
  assert.ok(loss < 0);
  equal(aura(db, 1), START + profit + loss);
  equal(conserved(db), before);
});

test('partial closes release proportional collateral without extending expiry or repricing the lot', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  const now = Date.now();
  const id = open(db, 40, 1, now);
  const p = position(db, id);
  const buy = quoteBuy(pool(db), 15.0001, config.tradeFee);
  const { payout } = closeShort(db, id, 1, 15.0001, 0, now + 1000);
  const remaining = position(db, id);
  assert.equal(remaining.shares, 24.9999);
  assert.equal(remaining.revision, 1);
  assert.equal(remaining.entry_price, p.entry_price);
  assert.equal(remaining.expires_at, now + 48 * HOUR);
  equal(payout, (p.collateral + p.escrow) * 15.0001 / 40 - buy.aura);
  equal(remaining.collateral, p.collateral * 24.9999 / 40);
  const second = position(db, open(db, 10, 1, now + 2000));
  assert.notEqual(second.entry_price, p.entry_price);
  assert.equal(second.expires_at, now + 48 * HOUR + 2000);
  closeShort(db, id, 1, remaining.shares, 1, now + 3000);
  equal(conserved(db), before);
});

test('insufficient collateral, reserve, or share concentration rejects opening atomically', (t) => {
  const db = fixture(t);
  const before = pool(db);
  db.exec('UPDATE users SET aura = 0 WHERE id = 1');
  assert.throws(() => open(db), /collateral/);
  db.exec('UPDATE short_reserve SET aura = 500');
  open(db, 40, 2);
  assert.throws(() => open(db, 40, 3), /insufficient funds/);
  db.exec('UPDATE short_reserve SET aura = 0');
  const current = pool(db);
  assert.throws(() => open(db, 10, 3), /insufficient funds/);
  assert.deepEqual(pool(db), current);
  assert.equal(ledger(db).length, 1);
  assert.ok(pool(db).share_reserve > before.share_reserve);
  db.exec('UPDATE short_reserve SET aura = 1000000');
  open(db, 50, 3);
  open(db, 50, 3);
  assert.throws(() => open(db, 50, 3), /short interest limit/);
});

test('opening rejects a position whose execution fees alone trigger immediate liquidation', (t) => {
  const db = fixture(t);
  const previous = config.tradeFee;
  config.tradeFee = 0.45;
  try {
    assert.throws(() => open(db), /liquidated immediately/);
    assert.equal(ledger(db).length, 0);
  } finally {
    config.tradeFee = previous;
  }
});

test('slippage-aware liquidation can trigger below 1.8 times entry', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  const id = open(db);
  const p = position(db, id);
  const stock = pool(db);
  const target = p.entry_price * 1.76;
  const shares = stock.share_reserve - Math.sqrt(stock.aura_reserve * stock.share_reserve / target);
  const q = ordinaryTrade(db, 'buy', shares);
  assert.ok(q.priceAfter < p.entry_price * 1.8);
  assert.equal(position(db, id).status, 'LIQUIDATED');
  assert.ok(spotPrice(pool(db)) > q.priceAfter);
  equal(conserved(db), before);
});

test('liquidation cascade reprices after each closure and squeezes a previously safe short', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  const first = open(db);
  const second = open(db, 40, 3);
  const stock = pool(db);
  const n = stock.share_reserve - Math.sqrt(stock.aura_reserve * stock.share_reserve / 15.9);
  const trade = quoteBuy(stock, n, config.tradeFee);
  const post = { aura_reserve: trade.newAuraReserve, share_reserve: trade.newShareReserve };
  const p1 = position(db, first);
  const p2 = position(db, second);
  const cost = quoteBuy(post, 40, config.tradeFee).aura;
  assert.ok(cost - p1.escrow < p1.collateral * config.shortLossRatio);
  assert.ok(cost - p2.escrow >= p2.collateral * config.shortLossRatio);
  ordinaryTrade(db, 'buy', n);
  assert.deepEqual(ledger(db).slice(2).map((e) => [e.position_id, e.kind]), [[second, 'LIQUIDATED'], [first, 'LIQUIDATED']]);
  assert.ok(spotPrice(pool(db)) > trade.priceAfter);
  equal(conserved(db), before);
});

test('price gaps consume insurance without making a user balance negative', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  const startingReserve = reserve(db);
  const id = open(db);
  const p = position(db, id);
  ordinaryTrade(db, 'buy', 470);
  const close = ledger(db).at(-1);
  assert.equal(position(db, id).status, 'LIQUIDATED');
  assert.ok(close.reserve_loss > 0);
  equal(reserve(db), startingReserve - close.reserve_loss);
  equal(close.pnl, -p.collateral);
  equal(aura(db, 1), START - p.collateral);
  equal(conserved(db), before);
});

test('an uninsured gap rolls back the market move and leaves the short intact', (t) => {
  const db = fixture(t);
  db.exec('UPDATE short_reserve SET aura = 400');
  const id = open(db);
  const before = conserved(db);
  const stock = pool(db);
  assert.throws(() => ordinaryTrade(db, 'buy', 470), /reserve cannot cover/);
  assert.deepEqual(pool(db), stock);
  assert.equal(position(db, id).status, 'OPEN');
  assert.equal(ledger(db).length, 1);
  equal(conserved(db), before);
});

test('48-hour expiry settles offline, records a warning, and runs exactly once', (t) => {
  const db = fixture(t);
  const before = conserved(db);
  const now = Date.now();
  const id = open(db, 40, 1, now);
  const until = now + 48 * HOUR;
  runShortMaintenance(db, until - HOUR);
  assert.equal(position(db, id).warned_at, until - HOUR);
  assert.equal(position(db, id).status, 'OPEN');
  runShortMaintenance(db, until - 1);
  assert.throws(() => closeShort(db, id, 1, 40, 0, until), /automatic settlement/);
  runShortMaintenance(db, until);
  runShortMaintenance(db, until + 1);
  assert.equal(position(db, id).status, 'EXPIRED');
  assert.equal(ledger(db).length, 2);
  equal(conserved(db), before);
});

test('the backend timer closes positions without API traffic', async (t) => {
  const db = fixture(t);
  const id = open(db, 40, 1, Date.now() - 48 * HOUR + 500);
  const previous = config.shortExpiryInterval;
  config.shortExpiryInterval = 1;
  const stop = startShortMaintenance(db);
  config.shortExpiryInterval = previous;
  try {
    const deadline = Date.now() + 5000;
    while (position(db, id).status === 'OPEN' && Date.now() < deadline) await delay(100);
    assert.equal(position(db, id).status, 'EXPIRED');
  } finally {
    stop();
  }
});

test('startup settles overdue positions persisted through downtime', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurafarm-shorts-'));
  const path = join(dir, 'exchange.db');
  try {
    const db = fixture(null, path);
    let id;
    try {
      id = open(db, 40, 1, Date.now() - 49 * HOUR);
      assert.equal(position(db, id).status, 'OPEN');
    } finally {
      db.close();
    }
    const restarted = openDb(path);
    const stop = startShortMaintenance(restarted);
    try {
      assert.equal(position(restarted, id).status, 'EXPIRED');
      assert.equal(ledger(restarted).length, 2);
    } finally {
      stop();
      restarted.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('separate SQLite connections cannot lock the same collateral twice', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurafarm-short-race-'));
  const path = join(dir, 'exchange.db');
  const db = fixture(null, path);
  try {
    db.exec('UPDATE users SET aura = 500 WHERE id = 1');
    const before = conserved(db);
    const workerModule = new URL('../src/db.js', import.meta.url);
    const shortsModule = new URL('../src/shorts.js', import.meta.url);
    const code = `
      import { parentPort, workerData } from 'node:worker_threads';
      import { openDb } from ${JSON.stringify(workerModule.href)};
      import { openShort } from ${JSON.stringify(shortsModule.href)};
      const db = openDb(workerData);
      parentPort.on('message', () => {
        try {
          openShort(db, 1, 1, 40, { minEntryPrice: 0, maxCollateral: Infinity });
          parentPort.postMessage('opened');
        } catch (err) {
          parentPort.postMessage(err.message);
        } finally {
          db.close();
          parentPort.close();
        }
      });
      parentPort.postMessage('ready');
    `;
    const workers = Array.from({ length: 2 }, () => new Worker(new URL(
      `data:text/javascript,${encodeURIComponent(code)}`,
    ), { workerData: path }));
    try {
      const next = (worker) => new Promise((resolve, reject) => {
        worker.once('message', resolve);
        worker.once('error', reject);
      });
      await Promise.all(workers.map(next));
      const results = workers.map(next);
      workers.forEach((worker) => worker.postMessage('open'));
      assert.deepEqual((await Promise.all(results)).sort(), ['Not enough aura to lock the required collateral.', 'opened']);
      assert.equal(ledger(db).length, 1);
      assert.ok(aura(db, 1) >= 0);
      equal(conserved(db), before);
    } finally {
      await Promise.all(workers.map((worker) => worker.terminate()));
    }
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('delisting settles every remaining lot through the AMM and prevents new shorts', (t) => {
  const db = fixture(t);
  const first = open(db);
  const second = open(db, 40, 3);
  const before = conserved(db);
  const price = spotPrice(pool(db));
  db.exec("UPDATE stocks SET symbol = 'WIFI' WHERE id = 1");
  runShortMaintenance(db);
  assert.deepEqual([first, second].map((id) => position(db, id).reason), ['DELISTED', 'DELISTED']);
  assert.ok(spotPrice(pool(db)) > price);
  assert.throws(() => open(db), /closed to new shorts/);
  equal(conserved(db), before);
});

test('report-driven removal settles shorts before refunding long holders', (t) => {
  const db = fixture(t);
  const id = open(db);
  db.exec('INSERT INTO holdings (user_id, stock_id, shares, cost_basis) VALUES (2, 1, 20, 200)');
  const before = conserved(db);
  const stock = pool(db);
  const buy = quoteBuy(stock, 40, config.tradeFee);
  const refund = buy.newAuraReserve * 20 / (buy.newShareReserve + 20);
  transaction(db, () => delistStock(db, stock, { reason: 'duplicate', reports: 5, needed: 5 }));
  assert.equal(position(db, id).reason, 'DELISTED');
  assert.equal(pool(db).status, 'delisted');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM holdings').get().n, 0);
  equal(aura(db, 2), START + refund);
  equal(conserved(db), before);
  assert.throws(() => open(db), /closed to new shorts/);
});

test('simultaneous HTTP closures authenticate the owner and reject duplicate revisions', async (t) => {
  const db = fixture(t);
  const server = createApp(db).listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const request = async (path, method = 'GET', body, token = 'owner') => {
    const response = await fetch(`http://localhost:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', cookie: `aura_session=${token}` },
    });
    return { status: response.status, data: await response.json() };
  };
  const expires = new Date(Date.now() + HOUR).toISOString();
  const session = db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)');
  session.run('owner', 1, expires);
  session.run('other', 2, expires);
  assert.equal((await request('/stocks/TEST/short/quote?shares=40', 'GET', null, 'missing')).status, 401);
  const { data: { quote } } = await request('/stocks/TEST/short/quote?shares=40');
  const order = { shares: 40, minEntryPrice: quote.pricePerShare, maxCollateral: quote.aura };
  const { data, status } = await request('/stocks/TEST/short', 'POST', order);
  assert.equal(status, 201);
  const path = `/shorts/${data.id}/close`;
  const partial = { shares: 20, revision: 0 };
  assert.equal((await request(path, 'POST', partial, 'other')).status, 400);
  const results = await Promise.all([request(path, 'POST', partial), request(path, 'POST', partial)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  assert.equal(position(db, data.id).shares, 20);
  assert.equal((await request('/stocks/TEST')).data.stock.shortInterest, 20);
  assert.equal((await request('/portfolio')).data.shorts[0].revision, 1);
  assert.equal((await request('/users/shorter', 'GET', null, 'other')).data.portfolio.shorts, undefined);
  assert.equal((await request(path, 'POST', { shares: 20, revision: 1 })).status, 200);
  assert.equal((await request(path, 'POST', { shares: 20, revision: 1 })).status, 400);
  assert.equal(ledger(db).length, 3);
});

test('an ordinary buy API request liquidates immediately and updates short interest', async (t) => {
  const db = fixture(t);
  const server = createApp(db).listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const id = open(db);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run('buyer', 2, new Date(Date.now() + HOUR).toISOString());
  const before = conserved(db);
  for (let i = 0; i < 8 && position(db, id).status === 'OPEN'; i++) {
    const shares = Math.floor(pool(db).share_reserve * 0.049);
    const response = await fetch(`http://localhost:${server.address().port}/api/stocks/TEST/buy`, {
      method: 'POST', body: JSON.stringify({ shares }),
      headers: { 'content-type': 'application/json', cookie: 'aura_session=buyer' },
    });
    assert.equal(response.status, 200);
    await response.json();
  }
  assert.equal(position(db, id).status, 'LIQUIDATED');
  equal(conserved(db), before);
  assert.deepEqual(verifyMarket(db), []);
});

test('net worth charts and leaderboard include short equity and replay locked collateral', (t) => {
  const db = fixture(t);
  const id = open(db, 40, 1, Date.now() - 2 * HOUR);
  ordinaryTrade(db, 'sell', 30);
  closeShort(db, id, 1, 10, 0);
  const p = portfolioOf(db, 1, true);
  assert.ok(p.shortValue > 0);
  assert.equal(netWorthHistory(db, 1, '24h').at(-1).value, p.netWorth);
  assert.equal(netWorthHistory(db, 1, '24h')[0].value, START);
  const rank = leaderboardStats(db).find((u) => u.id === 1);
  assert.equal(rank.netWorth, p.netWorth);
  assert.equal(rank.change24h, Math.round((p.netWorth - START) * 100) / 100);
});
