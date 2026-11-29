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

test('bots list left-out memes one by one during the history, and a rerun can keep the same bots', () => {
  const db = openDb(':memory:');
  seed(db);
  const summary = simulate(db, { bots: 150, days: 10, trades: 8_000, seed: 4, botAura: 100_000, relist: 5, shortShare: 0.5 });
  assert.equal(summary.relisted.length, 5);
  assert.ok(summary.shorts.opened > 10, `only ${summary.shorts.opened} shorts`);
  assert.ok(summary.shorts.CLOSE + summary.shorts.EXPIRED > 0, 'some shorts end');
  const openShorts = db.prepare("SELECT COUNT(*) AS n FROM short_positions WHERE status = 'OPEN'").get().n;
  assert.equal(openShorts, summary.shorts.open);
  // Each short ends at most once (no position bought back twice).
  const twice = db.prepare("SELECT position_id FROM short_trades WHERE kind != 'OPEN' GROUP BY position_id HAVING COUNT(*) > 1").all();
  assert.deepEqual(twice, []);
  assert.deepEqual(verifyMarket(db), []);
  const listed = db.prepare(`
    SELECT s.id, s.symbol, s.created_at, s.starting_price, s.creator_id, u.is_bot,
      (SELECT MIN(created_at) FROM trades t WHERE t.stock_id = s.id) AS firstTrade,
      (SELECT user_id FROM trades t WHERE t.stock_id = s.id ORDER BY id LIMIT 1) AS firstBuyer
    FROM stocks s JOIN users u ON u.id = s.creator_id ORDER BY s.created_at`).all();
  assert.equal(listed.length, 5);
  assert.equal(new Set(listed.map((s) => s.created_at.slice(0, 10))).size >= 4, true, 'listings are spread out');
  for (const s of listed) {
    assert.equal(s.is_bot, 1);
    assert.equal(s.starting_price, 10);
    assert.equal(s.firstTrade, s.created_at, `${s.symbol}: nobody trades it before it is listed`);
    assert.equal(s.firstBuyer, s.creator_id, `${s.symbol}: the creator buys first`);
  }

  // Rerun with the same bot accounts: names and ids stay, the bot-listed memes go back to the catalogue.
  const bots = db.prepare('SELECT id, username FROM users WHERE is_bot = 1 ORDER BY id').all();
  resetMarket(db, { keepBots: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stocks WHERE creator_id IS NOT NULL').get().n, 0);
  simulate(db, { days: 10, trades: 8_000, seed: 9, botAura: 100_000, relist: 5, keepBots: true, shortShare: 0.5 });
  assert.deepEqual(db.prepare('SELECT id, username FROM users WHERE is_bot = 1 ORDER BY id').all(), bots);
  assert.ok(db.prepare('SELECT MIN(starting_aura) AS lo, MAX(starting_aura) AS hi FROM users WHERE is_bot = 1').get().hi === 100_000);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stocks WHERE creator_id IS NOT NULL').get().n, 5);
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
