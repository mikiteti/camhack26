import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { captchaRequest } from './captcha-fixture.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

let db, server, base;

before(async () => {
  db = openDb(':memory:');
  seed(db);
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
      body: body ? JSON.stringify(data.body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}

test('watchlist: each account has its own, and it needs a login', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/watchlist')).status, 401);
  assert.equal((await anon('PUT', '/watchlist/CAPY')).status, 401);

  const alice = client();
  const bob = client();
  await alice('POST', '/auth/register', { username: 'watch_alice', password: 'password1' });
  await bob('POST', '/auth/register', { username: 'watch_bob', password: 'password1' });

  assert.deepEqual((await alice('GET', '/watchlist')).body, { symbols: [] });
  assert.deepEqual((await alice('PUT', '/watchlist/CAPY')).body, { symbols: ['CAPY'] });
  assert.deepEqual((await alice('PUT', '/watchlist/capy')).body, { symbols: ['CAPY'] }); // case-insensitive, no duplicates
  assert.deepEqual((await alice('PUT', '/watchlist/HONK')).body.symbols.sort(), ['CAPY', 'HONK']);
  assert.equal((await alice('PUT', '/watchlist/NOPE')).status, 404);

  // Bob doesn't see Alice's stars, and his own don't touch hers.
  assert.deepEqual((await bob('GET', '/watchlist')).body, { symbols: [] });
  await bob('PUT', '/watchlist/GRSS');
  assert.deepEqual((await bob('GET', '/watchlist')).body, { symbols: ['GRSS'] });

  assert.deepEqual((await alice('DELETE', '/watchlist/CAPY')).body, { symbols: ['HONK'] });
  assert.deepEqual((await alice('DELETE', '/watchlist/CAPY')).body, { symbols: ['HONK'] }); // removing twice is fine
  assert.deepEqual((await alice('GET', '/watchlist')).body, { symbols: ['HONK'] });
  assert.deepEqual((await bob('GET', '/watchlist')).body, { symbols: ['GRSS'] });
});
