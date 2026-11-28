import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, backfillEntryBasis, markBots } from '../src/db.js';
import bcrypt from 'bcryptjs';
import { seed } from '../src/seed.js';
import { simulate, verifyMarket, resetMarket } from '../src/simulate.js';
import { advanceMarket } from '../src/advance.js';
import { quoteBuy } from '../src/amm.js';

test('simulation lands prices near their aura rating and everything agrees', () => {
  const db = openDb(':memory:');
  seed(db);
  const summary = simulate(db, { bots: 200, days: 7, trades: 12_000, seed: 1 });
  assert.ok(summary.trades > 8_000, `only ${summary.trades} trades`);
  assert.ok(summary.priceVsRating.median > 0.85 && summary.priceVsRating.median < 1.15);
  assert.deepEqual(verifyMarket(db), []);

  const first = db.prepare('SELECT MIN(created_at) AS t FROM trades').get().t;
  assert.ok(new Date(first + 'Z') < new Date(Date.now() - 5 * 86_400_000), 'history is backdated');

  // Same seed again after a reset gives the same market.
  const prices = db.prepare('SELECT aura_reserve / share_reserve AS p FROM stocks ORDER BY id').all();
  resetMarket(db);
  simulate(db, { bots: 200, days: 7, trades: 12_000, seed: 1, endTime: Date.parse(summary.to) });
  const again = db.prepare('SELECT aura_reserve / share_reserve AS p FROM stocks ORDER BY id').all();
  assert.deepEqual(again, prices);
  assert.deepEqual(verifyMarket(db), []);
});

test('entry prices are rebuilt from the trade log for older databases', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 50, days: 3, trades: 2_000, seed: 3 });
  const before = db.prepare('SELECT user_id, stock_id, entry_basis FROM holdings ORDER BY user_id, stock_id').all();
  db.exec('UPDATE holdings SET entry_basis = NULL');
  backfillEntryBasis(db);
  const after = db.prepare('SELECT user_id, stock_id, entry_basis FROM holdings ORDER BY user_id, stock_id').all();
  for (let i = 0; i < before.length; i++) {
    assert.ok(Math.abs(before[i].entry_basis - after[i].entry_basis) <= 1e-6 * before[i].entry_basis, `row ${i}`);
  }
});

test('simulated accounts that lost their bot flag get it back, real accounts stay real', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 30, days: 2, trades: 300, seed: 5 });
  for (const name of ['realone', 'realtwo']) {
    db.prepare('INSERT INTO users (username, password_hash, aura) VALUES (?, ?, 100000)').run(name, bcrypt.hashSync('samepass', 4));
  }
  db.exec('UPDATE users SET is_bot = 0'); // as if a database had lost the flags
  assert.equal(markBots(db), 30);
  const people = db.prepare('SELECT username FROM users WHERE is_bot = 0 ORDER BY username').all().map((u) => u.username);
  assert.deepEqual(people, ['realone', 'realtwo']);
});

test('advancing the market shifts time back and lets the bots trade forward, keeping everything consistent', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 60, days: 4, trades: 3_000, seed: 7 });
  // a real player holding some shares
  const stock = db.prepare('SELECT * FROM stocks ORDER BY id LIMIT 1').get();
  const q = quoteBuy(stock, 10, 0);
  const uid = Number(db.prepare("INSERT INTO users (username, password_hash, aura) VALUES ('realone', 'x', 90000)").run().lastInsertRowid);
  db.prepare(`INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after, created_at)
    VALUES (?, ?, 'buy', 10, ?, ?, ?, datetime('now', '-1 minute'))`).run(uid, stock.id, q.aura, q.pricePerShare, q.priceAfter);
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, strftime(\'%Y-%m-%d %H:%M:%f\', \'now\', \'-1 minute\'))').run(stock.id, q.priceAfter);
  db.prepare('UPDATE stocks SET aura_reserve = ?, share_reserve = ? WHERE id = ?').run(q.newAuraReserve, q.newShareReserve, stock.id);
  db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis) VALUES (?, ?, 10, ?, ?)').run(uid, stock.id, q.aura, q.aura);

  const before = db.prepare('SELECT COUNT(*) AS n, MAX(created_at) AS last FROM trades').get();
  const mine = db.prepare('SELECT created_at FROM trades WHERE user_id = ?').get(uid).created_at;
  const summary = advanceMarket(db, { days: 2, trades: 1_500, seed: 9 });

  assert.ok(summary.trades > 500, `only ${summary.trades} trades`);
  const after = db.prepare('SELECT COUNT(*) AS n, MAX(created_at) AS last FROM trades').get();
  assert.equal(after.n, before.n + summary.trades);
  // my trade moved exactly two days back, and my position is untouched
  const shifted = db.prepare("SELECT datetime(?, '-2 days') AS t").get(mine).t;
  assert.equal(db.prepare('SELECT created_at FROM trades WHERE user_id = ?').get(uid).created_at, shifted);
  assert.equal(db.prepare('SELECT shares FROM holdings WHERE user_id = ?').get(uid).shares, 10);
  assert.equal(db.prepare('SELECT aura FROM users WHERE id = ?').get(uid).aura, 90000);
  // the market's history now runs up to (about) now again
  assert.ok(Date.parse(after.last + 'Z') > Date.now() - 3_600_000);
  assert.deepEqual(verifyMarket(db), []);
});
