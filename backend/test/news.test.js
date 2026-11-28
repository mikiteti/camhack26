import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

let server, base, db;

before(async () => {
  db = openDb(':memory:');
  seed(db);
  server = createApp(db).listen(0);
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
  // Same move, same story.
  const again = (await (await fetch(`${base}/news`)).json()).items.find((n) => n.symbol === 'CAPY');
  assert.equal(again.headline, capy.headline);
});
