import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { captchaRequest } from './captcha-fixture.js';

let server, base, db;

before(async () => {
  db = openDb(':memory:');
  seed(db);
  // One simulated trader, richer than any new player, so it ranks first once bots are counted.
  db.prepare("INSERT INTO users (username, password_hash, aura, is_bot) VALUES ('robo_rich', 'x', 99000000, 1)").run();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const data = path === '/auth/register' ? captchaRequest(db, body, cookie) : { body, cookie };
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie: data.cookie },
      body: data.body ? JSON.stringify(data.body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

test('trader watchlist: per account, players and bots, not yourself', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/trader-watchlist')).status, 401);
  assert.equal((await anon('PUT', '/trader-watchlist/robo_rich')).status, 401);

  const alice = client();
  const bob = client();
  await alice('POST', '/auth/register', { username: 'tw_alice', password: 'password1' });
  await bob('POST', '/auth/register', { username: 'tw_bob', password: 'password1' });

  assert.deepEqual((await alice('GET', '/trader-watchlist')).body, { usernames: [] });
  assert.deepEqual((await alice('PUT', '/trader-watchlist/tw_bob')).body, { usernames: ['tw_bob'] });
  assert.deepEqual((await alice('PUT', '/trader-watchlist/TW_BOB')).body, { usernames: ['tw_bob'] }); // case-insensitive, no duplicates
  assert.deepEqual((await alice('PUT', '/trader-watchlist/robo_rich')).body, { usernames: ['tw_bob', 'robo_rich'] });
  assert.equal((await alice('PUT', '/trader-watchlist/nobody_here')).status, 404);
  assert.equal((await alice('PUT', '/trader-watchlist/tw_alice')).status, 400);

  assert.deepEqual((await bob('GET', '/trader-watchlist')).body, { usernames: [] });

  assert.deepEqual((await alice('DELETE', '/trader-watchlist/tw_bob')).body, { usernames: ['robo_rich'] });
  assert.deepEqual((await alice('DELETE', '/trader-watchlist/tw_bob')).body, { usernames: ['robo_rich'] }); // removing twice is fine
});

test('leaderboard ?watching=1 lists only watched traders, bots included', async () => {
  const carol = client();
  const dave = client();
  await carol('POST', '/auth/register', { username: 'tw_carol', password: 'password1' });
  await dave('POST', '/auth/register', { username: 'tw_dave', password: 'password1' });

  const empty = await carol('GET', '/leaderboard?watching=1');
  assert.equal(empty.body.total, 0);
  assert.deepEqual(empty.body.leaderboard, []);

  await carol('PUT', '/trader-watchlist/tw_dave');
  await carol('PUT', '/trader-watchlist/robo_rich');

  // Bots are off, but the watched bot still shows, ranked among everyone (first: it's the richest).
  const lb = (await carol('GET', '/leaderboard?watching=1')).body;
  assert.equal(lb.watching, true);
  assert.equal(lb.total, 2);
  assert.deepEqual(lb.leaderboard.map((u) => u.username), ['robo_rich', 'tw_dave']);
  assert.equal(lb.leaderboard[0].rank, 1);
  assert.equal(lb.leaderboard[0].isBot, true);
  // A person keeps the rank they have among people.
  const people = (await carol('GET', '/leaderboard?limit=200')).body.leaderboard;
  assert.equal(lb.leaderboard[1].rank, people.find((u) => u.username === 'tw_dave').rank);
  assert.equal(lb.me.username, 'tw_carol'); // your own row still comes back

  // Search works inside the watchlist.
  const found = (await carol('GET', '/leaderboard?watching=1&q=dave')).body;
  assert.deepEqual(found.leaderboard.map((u) => u.username), ['tw_dave']);

  // Logged out, the watchlist view is just empty.
  assert.equal((await client()('GET', '/leaderboard?watching=1')).body.total, 0);
});

test('reopening a database made before the trader watchlist adds the table and keeps the data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-'));
  const file = path.join(dir, 'old.db');
  let old = openDb(file);
  seed(old);
  old.exec('DROP TABLE trader_watchlist'); // as it was before this change
  const users = old.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  old.close();

  const reopened = openDb(file);
  assert.equal(reopened.prepare('SELECT COUNT(*) AS n FROM users').get().n, users);
  assert.equal(reopened.prepare('SELECT COUNT(*) AS n FROM trader_watchlist').get().n, 0);
  reopened.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
