import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { captchaRequest } from './captcha-fixture.js';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { levelFor, questIdsFor } from '../src/routes/game.js';
import { ageForReturn, memeAge } from '../src/memeAge.js';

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
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: data.cookie }, body: body ? JSON.stringify(data.body) : undefined });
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
  assert.deepEqual(r.body.reward, { streak: 1, xp: 25, aura: 250 });
  assert.equal(r.body.aura, config.startingAura + 250);
  assert.equal((await api('POST', '/game/daily')).status, 409);
  const p = (await api('GET', '/game/profile')).body.profile;
  assert.equal(p.streak, 1);
  assert.equal(p.claimedToday, true);
});

test('XP comes from trades too, and quests can be claimed once when done', async () => {
  const api = await user('quester');
  await api('POST', '/stocks/OHIO/buy', { shares: 1 });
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

test('Meme Age scale: +10% or better is 16, break-even is 58, -10% or worse is 100', () => {
  assert.equal(ageForReturn(25), 16);
  assert.equal(ageForReturn(10), 16);
  assert.equal(ageForReturn(0), 58);
  assert.equal(ageForReturn(-5), 79);
  assert.equal(ageForReturn(-10), 100);
  assert.equal(ageForReturn(-60), 100);
});

test('buying alone never makes you young: a fresh buy is a small loss, and age never changes the daily reward', async () => {
  const api = await user('trendy');
  assert.equal((await api('GET', '/game/age')).body.age.years, null); // no trades, no age
  // A big buy makes this stock the market's top riser, but you only paid fee and slippage.
  await api('POST', '/stocks/GRSS/buy', { aura: 8_000 });
  const { age } = (await api('GET', '/game/age')).body;
  assert.equal(age.holdings[0].symbol, 'GRSS');
  assert.equal(age.topRisers[0].symbol, 'GRSS');
  assert.ok(age.returnPct < 0, `return ${age.returnPct}`);
  assert.ok(age.years > 58, `age ${age.years}`);
  assert.equal(age.multiplier, undefined); // just for fun: no multiplier

  const r = await api('POST', '/game/daily');
  assert.deepEqual(r.body.reward, { streak: 1, xp: 25, aura: 250 });
  assert.deepEqual((await api('GET', '/game/profile')).body.profile.age, { years: age.years, returnPct: age.returnPct });
});

test('anyone can see anyone’s Meme Age on their portfolio, logged in or not', async () => {
  const api = await user('agepub');
  await api('POST', '/stocks/GRSS/buy', { aura: 5_000 });
  const own = (await api('GET', '/game/age')).body.age;
  const anon = client();
  const seen = (await anon('GET', '/users/AGEPUB/age')).body;
  assert.equal(seen.username, 'agepub');
  assert.equal(seen.age.years, own.years);
  assert.equal(seen.age.returnPct, own.returnPct);
  assert.equal(seen.age.holdings[0].symbol, 'GRSS');
  assert.equal((await anon('GET', '/users/nobody_like_this/age')).status, 404);
});

test('today’s change counts what happened in the last 24 hours, not what was just bought', async () => {
  const api = await user('todaytrader');
  const anon = client();
  const zero = (await anon('GET', '/users/todaytrader/today')).body;
  assert.deepEqual(zero, { username: 'todaytrader', holdings: { abs: 0, pct: 0 }, worth: { abs: 0, pct: 0 } });
  // Buying swaps aura for shares: worth barely moves, and selling right back would lose only fees and slippage.
  await api('POST', '/stocks/GRSS/buy', { aura: 5_000 });
  const bought = (await anon('GET', '/users/todaytrader/today')).body;
  assert.ok(Math.abs(bought.worth.abs) < 100, `worth moved ${bought.worth.abs}`);
  assert.ok(bought.holdings.abs <= 0 && bought.holdings.abs > -500, `holdings moved ${bought.holdings.abs}`);
  // Then the price jumps 21% (same pool depth): now the day is up by about 21% of the position.
  db.prepare("UPDATE stocks SET aura_reserve = aura_reserve * 1.1, share_reserve = share_reserve / 1.1 WHERE symbol = 'GRSS'").run();
  const pumped = (await anon('GET', '/users/todaytrader/today')).body;
  assert.ok(pumped.worth.abs > 900 && pumped.worth.abs < 1_100, `worth moved ${pumped.worth.abs}`);
  assert.ok(pumped.worth.pct > 9 && pumped.worth.pct < 11, `worth moved ${pumped.worth.pct}%`);
  assert.ok(pumped.holdings.abs > 900, `holdings moved ${pumped.holdings.abs}`);
  assert.equal((await anon('GET', '/users/nobody_like_this/today')).status, 404);
});

test('a winning trader is 16 and a losing one is a boomer', () => {
  const db = openDb(':memory:');
  seed(db);
  const stock = db.prepare('SELECT * FROM stocks ORDER BY id LIMIT 1').get();
  const price = stock.aura_reserve / stock.share_reserve;
  const trader = (name) => {
    const uid = Number(db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(name, 'x').lastInsertRowid);
    // bought 100 shares at today's price
    db.prepare(`INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after)
      VALUES (?, ?, 'buy', 100, ?, ?, ?)`).run(uid, stock.id, 100 * price, price, price);
    db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis) VALUES (?, ?, 100, ?, ?)').run(uid, stock.id, 100 * price, 100 * price);
    return uid;
  };
  const a = trader('winner');
  const b = trader('loser');
  db.prepare('UPDATE stocks SET aura_reserve = aura_reserve * 1.2 WHERE id = ?').run(stock.id); // price +20%
  assert.equal(memeAge(db, a).years, 16);
  db.prepare('UPDATE stocks SET aura_reserve = aura_reserve / 1.2 * 0.8 WHERE id = ?').run(stock.id); // now -20%
  assert.equal(memeAge(db, b).years, 100);
  const flat = memeAge(db, b);
  assert.ok(flat.returnPct < -19 && flat.returnPct > -21, `return ${flat.returnPct}`);
});
