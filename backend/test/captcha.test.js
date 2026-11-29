import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { CAPTCHA_TTL_MS, startCaptchaCleanup } from '../src/captcha.js';
import { CAPTCHA_ALPHABET } from '../src/captchaMedia.js';
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { captchaFixture } from './captcha-fixture.js';

async function setup(t) {
  const db = openDb(':memory:');
  const server = createApp(db).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  async function post(path, body, cookie = '', headers = {}) {
    const res = await fetch(`http://localhost:${server.address().port}/api/auth/${path}`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', cookie, ...headers },
    });
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  return { db, post };
}

function signUp(post, username, challenge, cookie = challenge?.cookie) {
  const { captchaAnswer, captchaId } = challenge ?? {};
  return post('register', { username, password: 'password1', captchaAnswer, captchaId }, cookie);
}

const noUsers = (db) => {
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
};

test('the registration API rejects missing or invented challenges', async (t) => {
  const { db, post } = await setup(t);
  assert.equal((await signUp(post, 'nakedapi')).status, 400);
  assert.equal((await signUp(post, 'invented', {
    captchaId: 'b'.repeat(64), captchaAnswer: 'ACDEFG', cookie: `aura_captcha=${'c'.repeat(64)}`,
  })).status, 400);
  noUsers(db);
});

test('an incorrect answer consumes the challenge and prevents reuse', async (t) => {
  const { db, post } = await setup(t);
  const challenge = captchaFixture(db);
  const result = await signUp(post, 'wrongguess', { ...challenge, captchaAnswer: 'ZZZZZZ' });
  assert.equal(result.status, 400);
  assert.equal(result.data.field, 'captcha');
  assert.match(result.data.error, /incorrect or expired/);
  assert.equal((await signUp(post, 'tryagain', challenge)).status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM captcha_challenges').get().n, 0);
  noUsers(db);
});

test('expired challenges fail and maintenance removes unused expired rows', async (t) => {
  const { db, post } = await setup(t);
  const expired = captchaFixture(db, { expiresAt: Date.now() - 1 });
  assert.equal((await signUp(post, 'expired', expired)).status, 400);
  const unused = captchaFixture(db, { expiresAt: Date.now() - 1 });
  const current = captchaFixture(db);
  db.prepare("INSERT INTO captcha_rate_limits VALUES ('generate', 'old', 1, ?)").run(Date.now() - 1);
  const stop = startCaptchaCleanup(db);
  stop();
  const find = db.prepare('SELECT id FROM captcha_challenges WHERE id = ?');
  assert.equal(find.get(unused.captchaId), undefined);
  assert.equal(find.get(current.captchaId).id, current.captchaId);
  assert.equal(db.prepare("SELECT count FROM captcha_rate_limits WHERE client = 'old'").get(), undefined);
  noUsers(db);
});

test('a challenge belongs to its anonymous session and a correct answer is case-insensitive', async (t) => {
  const { db, post } = await setup(t);
  const challenge = captchaFixture(db);
  const other = captchaFixture(db);
  assert.equal((await signUp(post, 'wrongbrowser', challenge, other.cookie)).status, 400);
  assert.equal((await signUp(post, 'nocookie', challenge, '')).status, 400);
  const result = await signUp(post, 'rightbrowser', { ...challenge, captchaAnswer: challenge.captchaAnswer.toLowerCase() });
  assert.equal(result.status, 201);
  assert.equal(result.data.user.aura, config.startingAura);
  assert.match(result.headers.get('set-cookie'), /^aura_session=/);
  assert.equal((await signUp(post, 'repeat', challenge)).status, 400);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  assert.equal((await post('login', { username: 'rightbrowser', password: 'password1' })).status, 200);
});

test('simultaneous registration attempts can award starting aura only once', async (t) => {
  const { db, post } = await setup(t);
  const challenge = captchaFixture(db);
  const results = await Promise.all([
    signUp(post, 'concurrentone', challenge),
    signUp(post, 'concurrenttwo', challenge),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 400]);
  const { users, awarded } = db.prepare('SELECT COUNT(*) AS users, SUM(aura) AS awarded FROM users').get();
  assert.equal(users, 1);
  assert.equal(awarded, config.startingAura);
});

test('the server sends raster and audio challenges without plaintext and invalidates on refresh', async (t) => {
  const { db, post } = await setup(t);
  const original = crypto.randomInt;
  let next = 0;
  const random = t.mock.method(crypto, 'randomInt', (...args) =>
    args.length === 1 && args[0] === CAPTCHA_ALPHABET.length ? next++ % CAPTCHA_ALPHABET.length : original(...args));
  syncBuiltinESMExports();
  try {
    const before = Date.now();
    const image = await post('captcha', { format: 'image' });
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Object.keys(image.data).sort(), ['id', 'image']);
    assert.match(image.data.id, /^[a-f0-9]{64}$/);
    const setCookie = image.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/i);
    const cookie = setCookie.split(';')[0];
    const png = Buffer.from(image.data.image, 'base64');
    const meta = await sharp(png).metadata();
    assert.equal(meta.format, 'png');
    assert.equal(meta.width, 290);
    assert.equal(meta.comments, undefined);
    assert.equal(meta.exif, undefined);
    const row = db.prepare('SELECT * FROM captcha_challenges WHERE id = ?').get(image.data.id);
    assert.ok(row.expires_ms >= before + CAPTCHA_TTL_MS && row.expires_ms <= Date.now() + CAPTCHA_TTL_MS);
    assert.equal(Object.values(row).includes(cookie.split('=')[1]), false);
    assert.match(row.answer_hash, /^[a-f0-9]{64}$/);
    assert.notEqual(row.answer_hash, 'ACDEFG');

    const refresh = await post('captcha', { format: 'audio' }, cookie);
    assert.equal(refresh.status, 200);
    assert.deepEqual(Object.keys(refresh.data).sort(), ['audio', 'id']);
    assert.notEqual(image.data.id, refresh.data.id);
    assert.equal(refresh.headers.get('set-cookie').split(';')[0], cookie);
    const wav = Buffer.from(refresh.data.audio, 'base64');
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
    const dataLength = wav.readUInt32LE(40);
    assert.equal(dataLength + dataLength % 2, wav.length - 44);
    assert.equal((await signUp(post, 'staleimage', { captchaId: image.data.id, captchaAnswer: 'ACDEFG', cookie })).status, 400);
    assert.equal((await signUp(post, 'spokenanswer', { captchaId: refresh.data.id, captchaAnswer: 'HJKMNP', cookie })).status, 201);
  } finally {
    random.mock.restore();
    syncBuiltinESMExports();
  }
});

test('generation, verification and registration have independent rate limits', async (t) => {
  const { db, post } = await setup(t);
  const previous = { ...config };
  t.after(() => Object.assign(config, previous));
  Object.assign(config, { captchaGenerationLimit: 1, captchaVerificationLimit: 3, captchaRegistrationLimit: 1, captchaTrustProxy: false });
  assert.equal((await post('captcha', { format: 'audio' })).status, 200);
  const generation = await post('captcha', { format: 'audio' }, '', { 'x-forwarded-for': '203.0.113.3' });
  assert.equal(generation.status, 429);
  assert.ok(Number(generation.headers.get('retry-after')) > 0);
  assert.equal((await signUp(post, 'firsttry')).status, 400);
  assert.equal((await signUp(post, 'allowed', captchaFixture(db))).status, 201);
  assert.equal((await signUp(post, 'registerlimited', captchaFixture(db))).status, 429);
  assert.equal((await signUp(post, 'verifylimited', captchaFixture(db))).status, 429);
  assert.deepEqual(db.prepare('SELECT scope, count FROM captcha_rate_limits ORDER BY scope').all().map((row) => [row.scope, row.count]),
    [['generate', 1], ['register', 1], ['verify', 3]]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
});
