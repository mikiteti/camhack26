import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

let server, base, db;

before(async () => {
  db = openDb(':memory:');
  seed(db);
  server = createApp(db, { newsRebuildMs: 0 }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

test('news: a big one-hour move becomes a story about that meme', async () => {
  const stock = db.prepare("SELECT id, symbol, name, starting_price FROM stocks WHERE symbol = 'CAPY'").get();
  // Price jumps 20% this hour.
  db.prepare("INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))")
    .run(stock.id, stock.starting_price * 1.2);
  const res = await fetch(`${base}/news`);
  assert.equal(res.status, 200);
  const { items } = await res.json();
  const capy = items.find((n) => n.symbol === 'CAPY');
  assert.ok(capy, 'CAPY story');
  assert.ok(['celebrity', 'clip'].includes(capy.kind));
  assert.ok(capy.changePercent >= 3);
  assert.ok(capy.headline.includes(stock.name));
  assert.ok(capy.blurb && capy.source && capy.at);
  // Detail: paragraphs with the real numbers, a quote and stats.
  assert.ok(capy.body.length >= 2);
  assert.ok(capy.body.some((p) => p.includes('CAPY went from')));
  assert.ok(capy.quote.text && capy.quote.by);
  assert.ok(capy.stats.find((s) => s.label === 'Move'));
  // Same move, same story.
  const again = (await (await fetch(`${base}/news`)).json()).items.find((n) => n.symbol === 'CAPY');
  assert.equal(again.headline, capy.headline);
});

test('news: whale trades, explainers and the market wrap fill a quiet day', async () => {
  const stock = db.prepare("SELECT id FROM stocks WHERE symbol = 'HONK'").get();
  const user = db.prepare("INSERT INTO users (username, password_hash) VALUES ('whale_watcher', 'x')").run().lastInsertRowid;
  db.prepare("INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after) VALUES (?, ?, 'buy', 100, 9000, 90, 95)")
    .run(user, stock.id);
  const { items } = await (await fetch(`${base}/news?limit=40`)).json();
  const whale = items.find((n) => n.kind === 'whale' && n.symbol === 'HONK');
  assert.ok(whale, 'whale story');
  assert.ok(whale.headline.includes('Â9,000.00'));
  assert.ok(!JSON.stringify(whale).includes('whale_watcher'), 'whales stay anonymous');
  assert.equal(items.filter((n) => n.kind === 'spotlight').length, 4);
  assert.equal(items.filter((n) => n.kind === 'wrap').length, 1);
  // Newest first.
  assert.deepEqual(items.map((n) => n.at), [...items.map((n) => n.at)].sort().reverse());
});
