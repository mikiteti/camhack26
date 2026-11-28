import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { levelFor, questIdsFor } from '../src/routes/game.js';
import { ageForAlignment, memeAge } from '../src/memeAge.js';

let server, base;
before(async () => {
  const db = openDb(':memory:');
  seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}
async function user(name) {
  const api = client();
  await api('POST', '/auth/register', { username: name, password: 'password1' });
  return api;
}

test('levels: 0 XP is level 1, 100 is level 2, 300 is level 3', () => {
  assert.equal(levelFor(0).level, 1);
  assert.equal(levelFor(99).level, 1);
  assert.equal(levelFor(100).level, 2);
  assert.equal(levelFor(300).level, 3);
  assert.deepEqual(levelFor(150), { level: 2, levelXp: 50, levelSize: 200, nextLevelAt: 300 });
});

test('daily quests always include the Brainrot Test plus two others', () => {
  const ids = questIdsFor('2026-11-28');
  assert.equal(ids.length, 3);
  assert.equal(ids[0], 'quiz');
  assert.equal(new Set(ids).size, 3);
});

test('game endpoints need a login', async () => {
  assert.equal((await client()('GET', '/game/profile')).status, 401);
  assert.equal((await client()('GET', '/game/quiz')).status, 401);
});

test('Brainrot Test: 10 questions without points, scored on the server, XP once a day', async () => {
  const api = await user('quizzer');
  const { body } = await api('GET', '/game/quiz');
  assert.equal(body.questions.length, 10);
  assert.equal(JSON.stringify(body).includes('points'), false);
  assert.equal(body.questions[0].options.length, 4);

  assert.equal((await api('POST', '/game/quiz', { answers: { grass: 0 } })).status, 400); // too few
  const all3 = Object.fromEntries(body.questions.map((q) => [q.id, 3]));
  const r1 = await api('POST', '/game/quiz', { answers: all3 });
  assert.equal(r1.status, 201);
  assert.equal(r1.body.result.score, 100);
  assert.equal(r1.body.result.title, 'Terminally Brainrotted');
  assert.equal(r1.body.result.xpEarned, 40);

  const all0 = Object.fromEntries(body.questions.map((q) => [q.id, 0]));
  const r2 = await api('POST', '/game/quiz', { answers: all0 });
  assert.equal(r2.body.result.score, 0);
  assert.equal(r2.body.result.xpEarned, 0); // second test today
  assert.equal(r2.body.result.best, 100);

  const p = (await api('GET', '/game/profile')).body.profile;
  assert.equal(p.brainrot.best, 100);
  assert.equal(p.brainrot.attempts, 2);
  assert.equal(p.xp, 40);
});

test('daily reward: once a day, pays aura and XP, starts a streak', async () => {
  const api = await user('dailyer');
  const r = await api('POST', '/game/daily');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.reward, { streak: 1, xp: 25, aura: 1000 });
  assert.equal(r.body.aura, 1_001_000);
  assert.equal((await api('POST', '/game/daily')).status, 409);
  const p = (await api('GET', '/game/profile')).body.profile;
  assert.equal(p.streak, 1);
  assert.equal(p.claimedToday, true);
});

test('XP comes from trades too, and quests can be claimed once when done', async () => {
  const api = await user('quester');
  await api('POST', '/stocks/WIFI/buy', { shares: 1 });
  assert.equal((await api('GET', '/game/profile')).body.profile.xp, 10);

  let quests = (await api('GET', '/game/quests')).body.quests;
  assert.equal((await api('POST', '/game/quests/quiz/claim')).status, 400); // not done yet
  const { questions } = (await api('GET', '/game/quiz')).body;
  await api('POST', '/game/quiz', { answers: Object.fromEntries(questions.map((q) => [q.id, 1])) });
  quests = (await api('GET', '/game/quests')).body.quests;
  assert.equal(quests.find((q) => q.id === 'quiz').done, true);
  const claim = await api('POST', '/game/quests/quiz/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.xpEarned, 30);
  assert.equal((await api('POST', '/game/quests/quiz/claim')).status, 409);
  assert.equal((await api('POST', '/game/quests/not_a_quest/claim')).status, 404);
});

test('leaderboard shows you and friends; friend profiles only', async () => {
  const a = await user('gamer_a');
  const b = await user('gamer_b');
  await user('stranger');
  await a('POST', '/friends/requests', { username: 'gamer_b' });
  await b('POST', '/friends/requests', { username: 'gamer_a' }); // accepts
  await b('POST', '/game/daily');
  const board = (await a('GET', '/game/leaderboard')).body.leaderboard;
  assert.deepEqual(board.map((p) => p.username), ['gamer_b', 'gamer_a']);
  assert.equal(board.find((p) => p.isMe).username, 'gamer_a');
  assert.equal((await a('GET', '/game/profile?user=gamer_b')).status, 200);
  assert.equal((await a('GET', '/game/profile?user=stranger')).status, 403);
});

test('Meme Age scale: 16 years when perfectly on trend, 100 at the opposite end', () => {
  assert.equal(ageForAlignment(1), 16);
  assert.equal(ageForAlignment(0.5), 58);
  assert.equal(ageForAlignment(0), 100);
});

test('holding the biggest riser makes you 16, and age never changes the daily reward', async () => {
  const api = await user('trendy');
  // A big buy makes this stock the market's top riser; everything else is flat.
  const { price } = (await api('GET', '/stocks/GRSS')).body.stock;
  await api('POST', '/stocks/GRSS/buy', { shares: Math.ceil(200_000 / price) });
  const { age } = (await api('GET', '/game/age')).body;
  assert.equal(age.holdings[0].symbol, 'GRSS');
  assert.equal(age.topRisers[0].symbol, 'GRSS');
  assert.equal(age.years, 16);
  assert.equal(age.multiplier, undefined); // just for fun: no multiplier

  const r = await api('POST', '/game/daily');
  assert.deepEqual(r.body.reward, { streak: 1, xp: 25, aura: 1000 });
  assert.deepEqual((await api('GET', '/game/profile')).body.profile.age, { years: 16, alignment: 1 });
});

test('holding a flat meme makes you middle-aged; holding the biggest faller makes you 100', () => {
  // Hand-built market: one stock rises 50%, one falls 50%, the rest stay flat.
  const db = openDb(':memory:');
  seed(db);
  const ids = db.prepare('SELECT id FROM stocks ORDER BY id').all().map((r) => r.id);
  const move = (id, factor) => {
    db.prepare('UPDATE stocks SET aura_reserve = aura_reserve * ? WHERE id = ?').run(factor, id);
    const { p } = db.prepare('SELECT aura_reserve / share_reserve AS p FROM stocks WHERE id = ?').get(id);
    db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, ?)').run(id, p);
  };
  move(ids[0], 1.5);
  move(ids[1], 0.5);
  const uid = Number(db.prepare("INSERT INTO users (username, password_hash) VALUES ('flat', 'x')").run().lastInsertRowid);
  const hold = (id) => db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis) VALUES (?, ?, 10, 10)').run(uid, id);

  hold(ids[2]); // a flat stock: middle of the pack
  const flat = memeAge(db, uid);
  assert.ok(flat.years > 16 && flat.years < 100, `flat holder should be between 16 and 100, got ${flat.years}`);

  db.prepare('DELETE FROM holdings WHERE user_id = ?').run(uid);
  hold(ids[1]); // the biggest faller
  assert.equal(memeAge(db, uid).years, 100);
});
