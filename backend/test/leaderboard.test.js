import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { leaderboardStats } from '../src/leaderboard.js';
import { config } from '../src/config.js';
import { spotPrice } from '../src/amm.js';

const START = config.startingAura;
const ago = (db, days) => db.prepare(`SELECT datetime('now', ?) AS t`).get(`-${days} days`).t;

function market() {
  const db = openDb(':memory:');
  seed(db);
  const stock = db.prepare("SELECT * FROM stocks WHERE symbol = 'MEME'").get();
  const now = spotPrice(stock);
  // MEME cost half today's price 3 days ago, and 80% of it a day and a half ago.
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)').run(stock.id, now * 0.5, ago(db, 3));
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)').run(stock.id, now * 0.8, ago(db, 1.5));
  // alice joined 10 days ago and bought 100 MEME 2 days ago at half price.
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
  const alice = leaderboardStats(db).find((u) => u.username === 'alice');
  const worth = START - cost + 100 * now;
  assert.ok(Math.abs(alice.netWorth - worth) < 0.01);
  // 24h ago she already held the shares, valued at 80% of today's price.
  assert.ok(Math.abs(alice.change24h - 100 * now * 0.2) < 0.01, `24h ${alice.change24h}`);
  // 7 days ago she had only her starting aura.
  assert.ok(Math.abs(alice.change7d - (worth - START)) < 0.01, `7d ${alice.change7d}`);
  assert.equal(alice.trades, 1);
  assert.equal(alice.bestPick.symbol, 'MEME');
  assert.ok(Math.abs(alice.bestPick.gainPct - 100) < 0.01);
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
    const res = await fetch(`http://localhost:${server.address().port}/api/leaderboard?sort=nope`);
    assert.equal(res.status, 400);
  } finally {
    server.close();
    db.close();
  }
});
