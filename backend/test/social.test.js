import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';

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
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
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

let alice, bob, carol, bobTradeId;

test('social endpoints need a login, unknown paths still 404', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/friends')).status, 401);
  assert.equal((await anon('GET', '/social/inbox')).status, 401);
  assert.equal((await anon('GET', '/definitely-not-a-route')).status, 404);
});

test('friend request → accept', async () => {
  alice = await user('alice');
  bob = await user('bob');
  carol = await user('carol');

  assert.equal((await alice('POST', '/friends/requests', { username: 'alice' })).status, 400);
  assert.equal((await alice('POST', '/friends/requests', { username: 'nobody_here' })).status, 404);

  const sent = await alice('POST', '/friends/requests', { username: 'BOB' }); // case-insensitive
  assert.equal(sent.status, 201);
  assert.equal(sent.body.status, 'pending');
  assert.equal((await alice('POST', '/friends/requests', { username: 'bob' })).status, 409);

  const bobView = await bob('GET', '/friends');
  assert.equal(bobView.body.incoming.length, 1);
  assert.equal(bobView.body.incoming[0].username, 'alice');
  assert.equal((await alice('GET', '/friends')).body.outgoing[0].username, 'bob');

  // Only the addressee can accept.
  const requestId = bobView.body.incoming[0].requestId;
  assert.equal((await alice('POST', `/friends/requests/${requestId}/accept`)).status, 404);
  assert.equal((await bob('POST', `/friends/requests/${requestId}/accept`)).status, 200);

  assert.deepEqual((await alice('GET', '/friends')).body.friends.map((f) => f.username), ['bob']);
  assert.deepEqual((await bob('GET', '/friends')).body.friends.map((f) => f.username), ['alice']);
  assert.equal((await alice('POST', '/friends/requests', { username: 'bob' })).status, 409);
});

test('requesting someone who already asked you accepts it; declining deletes', async () => {
  await carol('POST', '/friends/requests', { username: 'alice' });
  const back = await alice('POST', '/friends/requests', { username: 'carol' });
  assert.equal(back.body.status, 'accepted');
  assert.equal((await carol('GET', '/friends')).body.friends.length, 1);

  await carol('POST', '/friends/requests', { username: 'bob' });
  const req = (await bob('GET', '/friends')).body.incoming[0];
  assert.equal((await bob('POST', `/friends/requests/${req.requestId}/decline`)).status, 200);
  assert.equal((await carol('GET', '/friends')).body.outgoing.length, 0);
});

test("friends see each other's trades and can react once each", async () => {
  const buy = await bob('POST', '/stocks/WIFI/buy', { shares: 10 });
  assert.equal(buy.status, 200);

  const feed = await alice('GET', '/friends/feed');
  assert.equal(feed.body.feed.length, 1);
  const item = feed.body.feed[0];
  assert.equal(item.user.username, 'bob');
  assert.equal(item.symbol, 'WIFI');
  bobTradeId = item.id;

  // Carol isn't Bob's friend: no feed, no reacting.
  assert.equal((await carol('GET', '/friends/feed')).body.feed.length, 0);
  assert.equal((await carol('POST', `/trades/${bobTradeId}/reactions`, { reaction: 'rocket' })).status, 403);
  // Can't react to your own trade, or with an unknown reaction.
  assert.equal((await bob('POST', `/trades/${bobTradeId}/reactions`, { reaction: 'rocket' })).status, 400);
  assert.equal((await alice('POST', `/trades/${bobTradeId}/reactions`, { reaction: 'banana' })).status, 400);

  let r = await alice('POST', `/trades/${bobTradeId}/reactions`, { reaction: 'rocket' });
  assert.deepEqual(r.body, { reactions: { rocket: 1 }, myReaction: 'rocket' });
  r = await alice('POST', `/trades/${bobTradeId}/reactions`, { reaction: 'diamond' }); // replaces
  assert.deepEqual(r.body, { reactions: { diamond: 1 }, myReaction: 'diamond' });
});

test('messages between friends only, with an inbox and unread count', async () => {
  assert.equal((await carol('POST', '/messages', { to: 'bob', body: 'hi' })).status, 403);
  assert.equal((await alice('POST', '/messages', { to: 'bob', body: '   ' })).status, 400);
  assert.equal((await alice('POST', '/messages', { to: 'bob', body: 'x'.repeat(141) })).status, 400);

  const sent = await alice('POST', '/messages', { to: 'bob', body: 'Diamond hands!', tradeId: bobTradeId });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.message.trade.symbol, 'WIFI');

  const inbox = await bob('GET', '/social/inbox');
  assert.equal(inbox.body.unread, 2); // the reaction + the message
  assert.deepEqual(inbox.body.items.map((i) => i.type).sort(), ['message', 'reaction']);
  const reaction = inbox.body.items.find((i) => i.type === 'reaction');
  assert.equal(reaction.from.username, 'alice');
  assert.equal(reaction.reaction, 'diamond');

  await bob('POST', '/social/inbox/read');
  assert.equal((await bob('GET', '/social/inbox')).body.unread, 0);

  await bob('POST', '/messages', { to: 'alice', body: 'thanks' });
  const convo = await alice('GET', '/messages?with=bob');
  assert.deepEqual(convo.body.messages.map((m) => m.body), ['Diamond hands!', 'thanks']);
});

test('unfriending stops reactions and messages', async () => {
  const bobId = (await alice('GET', '/friends')).body.friends.find((f) => f.username === 'bob').id;
  assert.equal((await alice('DELETE', `/friends/${bobId}`)).status, 200);
  assert.equal((await alice('POST', `/trades/${bobTradeId}/reactions`, { reaction: 'fire' })).status, 403);
  assert.equal((await alice('POST', '/messages', { to: 'bob', body: 'hello?' })).status, 403);
  assert.equal((await alice('GET', '/friends/feed')).body.feed.length, 0);
});

test('friends board ranks you and your friends by net worth', async () => {
  // alice is friends with carol (bob was unfriended above)
  await carol('POST', '/stocks/GRSS/buy', { shares: 20 });
  const { body } = await alice('GET', '/friends/board');
  assert.deepEqual(body.board.map((b) => b.username).sort(), ['alice', 'carol']);
  const me = body.board.find((b) => b.isMe);
  assert.equal(me.username, 'alice');
  assert.equal(me.buys, 0);
  const c = body.board.find((b) => b.username === 'carol');
  assert.equal(c.buys, 1);
  assert.ok(body.board[0].netWorth >= body.board[1].netWorth);
  assert.equal(typeof c.pnlPercent, 'number');
});

test('achievements unlock from real activity and are visible to friends only', async () => {
  let a = (await alice('GET', '/achievements')).body;
  assert.equal(a.username, 'alice');
  assert.ok(a.achievements.every((x) => !x.unlocked));

  // a big buy then a quick sell: first trade, whale, paper hands
  const { price } = (await alice('GET', '/stocks/WIFI')).body.stock;
  const shares = Math.ceil(120_000 / price); // comfortably over the 100,000 aura whale line
  await alice('POST', '/stocks/WIFI/buy', { shares });
  await alice('POST', '/stocks/WIFI/sell', { shares: 100 });

  a = (await alice('GET', '/achievements')).body;
  const on = Object.fromEntries(a.achievements.map((x) => [x.id, x.unlocked]));
  assert.equal(on.first_trade, true);
  assert.equal(on.whale, true);
  assert.equal(on.paper_hands, true);
  assert.equal(on.social_butterfly, false);

  assert.equal((await alice('GET', '/achievements?user=carol')).status, 200);
  assert.equal((await alice('GET', '/achievements?user=bob')).status, 403);
  assert.equal((await alice('GET', '/achievements?user=nobody_here')).status, 404);
});
