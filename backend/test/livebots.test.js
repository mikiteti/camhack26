import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { simulate, verifyMarket } from '../src/simulate.js';
import { backfillLiveBots, createLiveBots, rhythm } from '../src/livebots.js';
import { botCounts, createBots, setBotsActive } from '../src/botAccounts.js';
import { config } from '../src/config.js';

// Drives the live bots with a fake clock from `from` for `seconds`.
function run(live, from, seconds) {
  const end = from + seconds * 1000;
  for (let t = from; t < end; t = Math.min(live.nextAt(), end)) live.runDue(t);
}

test('live bots trade at the requested rate, through the real bookkeeping', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 300, days: 3, trades: 4_000, seed: 4 });
  const before = db.prepare('SELECT MAX(id) AS id FROM trades').get().id;

  const live = createLiveBots(db, { tps: 4, flat: true, seed: 9, log: () => {} });
  run(live, Date.UTC(2026, 10, 30, 12), 30 * 60);

  const trades = db.prepare('SELECT user_id, aura_amount, side, price_per_share FROM trades WHERE id > ?').all(before);
  const target = 4 * 30 * 60;
  assert.ok(Math.abs(trades.length - target) < target * 0.15, `${trades.length} trades, wanted about ${target}`);
  assert.equal(live.stats.trades, trades.length);
  assert.ok(live.stats.buys > trades.length * 0.25 && live.stats.sells > trades.length * 0.25, 'both buys and sells');
  // Only bots trade, and lots of different ones.
  const bots = new Set(db.prepare('SELECT id FROM users WHERE is_bot = 1').all().map((u) => u.id));
  assert.ok(trades.every((t) => bots.has(t.user_id)));
  assert.ok(new Set(trades.map((t) => t.user_id)).size > 100);
  // People like round numbers.
  // (A buy of "Â5,000 worth" buys the nearest whole number of shares, so it costs within half a share of 5,000.)
  const twoDigits = (x) => { const m = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.round(x / m) * m; };
  const round = trades.filter((t) => {
    if (t.side !== 'buy') return false;
    const nice = twoDigits(t.aura_amount);
    return /^(1|15|2|25|3|4|5|6|75|8)0+$/.test(String(Math.round(nice))) && Math.abs(t.aura_amount - nice) <= t.price_per_share / 2 + 0.01;
  });
  assert.ok(round.length > trades.length * 0.1, `only ${round.length} round buys`);
  // Some bots short memes and cover them again, through the real short positions.
  const shortTrades = db.prepare('SELECT kind, COUNT(*) AS n FROM short_trades GROUP BY kind').all();
  const count = (kind) => shortTrades.find((s) => s.kind === kind)?.n ?? 0;
  assert.ok(live.stats.shorts > 10, `only ${live.stats.shorts} shorts`);
  assert.ok(live.stats.covers > 0, 'no shorts were covered');
  assert.equal(count('OPEN'), live.stats.shorts);
  assert.equal(count('CLOSE'), live.stats.covers);
  assert.ok(live.stats.shorts < trades.length * 0.1, 'shorts stay a small part of the market');
  const shorters = db.prepare('SELECT DISTINCT p.user_id FROM short_positions p').all().map((p) => p.user_id);
  assert.ok(shorters.length > 10 && shorters.every((id) => bots.has(id)));
  // Balances, holdings, pools and price history still agree with the trade log (shorts included).
  assert.deepEqual(verifyMarket(db), []);
  // Prices follow each meme's fair price.
  const m = live.market();
  assert.ok(m.some((stock) => stock.symbol === 'PORD' && stock.rating === 71));
  const ratios = m.map((s) => s.price / s.target).sort((a, b) => a - b);
  const median = ratios[Math.floor(ratios.length / 2)];
  assert.ok(median > 0.9 && median < 1.1, `median price / fair price ${median}`);
});

test('the daily rhythm averages out to the requested rate', () => {
  let sum = 0;
  const week = Date.UTC(2026, 10, 30);
  for (let m = 0; m < 7 * 24 * 60; m++) sum += rhythm(week + m * 60_000);
  assert.ok(Math.abs(sum / (7 * 24 * 60) - 1) < 0.01);
  assert.ok(rhythm(Date.UTC(2026, 11, 2, 20)) > 1.5 * rhythm(Date.UTC(2026, 11, 2, 4)) * 3, 'evenings busier than nights');
});

test('live bots refuse to start without bots or with a silly rate', () => {
  const db = openDb(':memory:');
  seed(db);
  assert.throws(() => createLiveBots(db, { tps: 1, log: () => {} }), /no active bots/);
  assert.throws(() => createLiveBots(db, { tps: 0, log: () => {} }), /tps/);
});

test('bots leave room under the short limits for real players', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 300, days: 3, trades: 4_000, seed: 4 });
  const live = createLiveBots(db, { tps: 10, flat: true, seed: 3, shortShare: 0.02, log: () => {} });
  run(live, Date.now(), 30 * 60);
  const { escrow } = db.prepare("SELECT COALESCE(SUM(escrow), 0) AS escrow FROM short_positions WHERE status = 'OPEN'").get();
  const { aura: reserve } = db.prepare('SELECT aura FROM short_reserve WHERE id = 1').get();
  assert.ok(escrow <= 0.02 * reserve + 1e-6, `bots use ${escrow} of a ${reserve} reserve`);

  const none = createLiveBots(db, { tps: 4, flat: true, seed: 2, shortShare: 0, log: () => {} });
  run(none, Date.now(), 10 * 60);
  assert.equal(none.stats.shorts, 0);
});

test('switched-off bots stop trading live, and new bots start with the normal starting aura', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 100, days: 2, trades: 1_000, seed: 6 });
  assert.equal(setBotsActive(db, false), 100);
  const names = createBots(db, 50, { seed: 1 });
  assert.equal(new Set(names).size, 50);
  assert.deepEqual({ ...botCounts(db) }, { bots: 150, active: 50 });
  const fresh = db.prepare('SELECT aura, starting_aura FROM users WHERE is_bot = 1 AND bot_active = 1').all();
  assert.ok(fresh.every((u) => u.aura === config.startingAura && u.starting_aura === config.startingAura));

  const before = db.prepare('SELECT MAX(id) AS id FROM trades').get().id;
  const live = createLiveBots(db, { tps: 2, flat: true, seed: 2, log: () => {} });
  run(live, Date.UTC(2026, 10, 30, 12), 20 * 60);
  const traders = db.prepare('SELECT DISTINCT u.bot_active FROM trades t JOIN users u ON u.id = t.user_id WHERE t.id > ?').all(before);
  assert.ok(live.stats.trades > 100);
  assert.deepEqual(traders.map((t) => t.bot_active), [1]);
  assert.deepEqual(verifyMarket(db), []);

  setBotsActive(db, false);
  assert.throws(() => createLiveBots(db, { tps: 1, log: () => {} }), /no active bots/);
});

test('backfill moves history back and fills the gap with live-bot trading at simulated times', () => {
  const db = openDb(':memory:');
  seed(db);
  simulate(db, { bots: 150, days: 3, trades: 2_000, seed: 8, shortShare: 0.8 });
  const lastBefore = Date.parse(db.prepare('SELECT MAX(created_at) AS t FROM trades').get().t.replace(' ', 'T') + 'Z');
  const before = db.prepare('SELECT MAX(id) AS id FROM trades').get().id;
  const t0 = Date.now();
  const r = backfillLiveBots(db, { days: 1, tps: 0.2, flat: true, seed: 5, shortShare: 0.8, log: () => {} });
  const at = (s) => Date.parse(s.replace(' ', 'T') + 'Z');
  const added = db.prepare('SELECT created_at FROM trades WHERE id > ?').all(before).map((t) => at(t.created_at));
  assert.ok(Math.abs(added.length - 0.2 * 86_400 * 0.75) < 0.2 * 86_400 * 0.4, `${added.length} trades`); // shorts take part of the rate
  assert.ok(Math.min(...added) >= lastBefore - 86_400_000, 'new trades come after the shifted history');
  assert.ok(Math.max(...added) <= Date.now(), 'nothing in the future');
  assert.ok(Math.max(...added) - Math.min(...added) > 20 * 3_600_000, 'spread over the day');
  assert.ok(Date.now() - t0 < 60_000);
  assert.ok(r.stats.shorts > 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM short_positions WHERE status = 'OPEN' AND expires_at <= ?").get(Date.now()).n, 0);
  assert.deepEqual(verifyMarket(db), []);
});
