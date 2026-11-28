import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, backfillEntryBasis } from '../src/db.js';
import { seed } from '../src/seed.js';
import { simulate, verifyMarket, resetMarket } from '../src/simulate.js';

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
