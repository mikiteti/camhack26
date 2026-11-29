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
  const buy = await bob('POST', '/stocks/OHIO/buy', { shares: 10 });
  assert.equal(buy.status, 200);

  const feed = await alice('GET', '/friends/feed');
  assert.equal(feed.body.feed.length, 1);
  const item = feed.body.feed[0];
  assert.equal(item.user.username, 'bob');
  assert.equal(item.symbol, 'OHIO');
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
  assert.equal(sent.body.message.trade.symbol, 'OHIO');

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
  await alice('POST', '/stocks/OHIO/buy', { aura: 6_000 }); // comfortably over the 5,000 aura whale line
  await alice('POST', '/stocks/OHIO/sell', { shares: 100 });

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

test('chat: conversation list, timeline with reactions, and per-conversation read', async () => {
  const ann = await user('chat_ann');
  const ben = await user('chat_ben');
  const cy = await user('chat_cy');
  await ann('POST', '/friends/requests', { username: 'chat_ben' });
  await ben('POST', '/friends/requests', { username: 'chat_ann' }); // accepts
  await ann('POST', '/friends/requests', { username: 'chat_cy' });
  await cy('POST', '/friends/requests', { username: 'chat_ann' }); // accepts

  // ben trades, ann reacts and messages; ben replies
  await ben('POST', '/stocks/OHIO/buy', { shares: 3 });
  const tradeId = (await ann('GET', '/friends/feed')).body.feed.find((t) => t.user.username === 'chat_ben').id;
  await ann('POST', `/trades/${tradeId}/reactions`, { reaction: 'fire' });
  await ann('POST', '/messages', { to: 'chat_ben', body: 'nice pick', tradeId });
  await ben('POST', '/messages', { to: 'chat_ann', body: 'thanks!' });

  // ann's list: ben first (recent), cy after (friend, no chat yet)
  const threads = (await ann('GET', '/messages/threads')).body.threads;
  assert.deepEqual(threads.map((t) => t.user.username), ['chat_ben', 'chat_cy']);
  assert.equal(threads[0].last.body, 'thanks!');
  assert.equal(threads[0].last.mine, false);
  assert.equal(threads[0].unread, 1);
  assert.equal(threads[1].last, null);
  assert.equal(threads[1].friend, true);

  // ben's timeline with ann: ann's reaction, ann's message, ben's reply, in order
  const thread = (await ben('GET', '/messages/thread?with=chat_ann')).body;
  assert.equal(thread.friend, true);
  assert.deepEqual(thread.items.map((i) => [i.type, i.mine]), [['reaction', false], ['message', false], ['message', true]]);
  assert.equal(thread.items[0].trade.symbol, 'OHIO');
  assert.equal(thread.items[1].trade.symbol, 'OHIO');

  // reading the conversation clears its unread count (reaction + message for ben)
  assert.equal((await ben('GET', '/messages/threads')).body.threads.find((t) => t.user.username === 'chat_ann').unread, 2);
  assert.equal((await ben('POST', '/messages/read', { with: 'chat_ann' })).status, 200);
  assert.equal((await ben('GET', '/messages/threads')).body.threads.find((t) => t.user.username === 'chat_ann').unread, 0);
  assert.equal((await ben('GET', '/social/inbox')).body.unread, 0);
  assert.equal((await ben('GET', '/messages/thread?with=nobody_here')).status, 404);
});

test('profile: edit username, display name and bio; change password', async () => {
  const pat = await user('prof_pat');
  await user('prof_taken');
  assert.equal((await client()('PATCH', '/auth/me', { bio: 'x' })).status, 401);

  const ok = await pat('PATCH', '/auth/me', { displayName: '  Pat   the Trader ', bio: 'Buys high,\n sells low' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.displayName, 'Pat the Trader');
  assert.equal(ok.body.user.bio, 'Buys high, sells low');
  assert.equal(ok.body.user.username, 'prof_pat');

  assert.equal((await pat('PATCH', '/auth/me', { displayName: 'x'.repeat(31) })).status, 400);
  assert.equal((await pat('PATCH', '/auth/me', { bio: 'x'.repeat(161) })).status, 400);
  assert.equal((await pat('PATCH', '/auth/me', { username: 'no spaces' })).status, 400);
  assert.equal((await pat('PATCH', '/auth/me', { username: 'PROF_TAKEN' })).status, 409);

  const renamed = await pat('PATCH', '/auth/me', { username: 'prof_patty', bio: '' });
  assert.equal(renamed.body.user.username, 'prof_patty');
  assert.equal(renamed.body.user.bio, null);
  assert.equal(renamed.body.user.displayName, 'Pat the Trader'); // untouched
  const pub = await client()('GET', '/users/prof_patty');
  assert.equal(pub.body.user.displayName, 'Pat the Trader');
  assert.equal((await client()('GET', '/users/prof_pat')).status, 404);

  // password: wrong current, too short, then success; other sessions are signed out
  const otherDevice = client();
  await otherDevice('POST', '/auth/login', { username: 'prof_patty', password: 'password1' });
  assert.equal((await pat('POST', '/auth/password', { currentPassword: 'nope', newPassword: 'newpass1' })).status, 403);
  assert.equal((await pat('POST', '/auth/password', { currentPassword: 'password1', newPassword: '123' })).status, 400);
  assert.equal((await pat('POST', '/auth/password', { currentPassword: 'password1', newPassword: 'newpass1' })).status, 200);
  assert.equal((await pat('GET', '/auth/me')).status, 200);
  assert.equal((await otherDevice('GET', '/auth/me')).status, 401);
  const relog = client();
  assert.equal((await relog('POST', '/auth/login', { username: 'prof_patty', password: 'password1' })).status, 401);
  assert.equal((await relog('POST', '/auth/login', { username: 'prof_patty', password: 'newpass1' })).status, 200);
});
