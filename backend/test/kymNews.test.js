import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { parseRss } from '../src/kymNews.js';

const item = ({ guid, title, link, date, body, img }) => `
    <item>
      <guid isPermaLink="false">${guid}</guid>
      <title>${title}</title>
      <pubDate>${date}</pubDate>
      <link>${link}</link>
      <description>${img ? `&lt;img alt="x" src="${img}" /&gt;` : ''}&lt;p&gt;${body}&lt;/p&gt;&lt;p&gt;Second paragraph.&lt;/p&gt;</description>
    </item>`;
const rss = (...items) => `<?xml version="1.0"?><rss version="2.0"><channel><title>KYM</title>${items.join('')}</channel></rss>`;

const FEEDS = {
  'https://knowyourmeme.com/newsfeed.rss': rss(
    item({ guid: 'post:2', title: 'It&#39;s Been 16 Years Since &quot;Man Of Culture&quot;', link: 'https://knowyourmeme.com/memes/man-of-culture', date: 'Sun, 29 Nov 2026 00:07:49 -0500', body: 'A look back &amp; a laugh.', img: 'https://i.kym-cdn.com/a.jpg' }),
    item({ guid: 'post:1', title: 'Elvis Pompadour Fetish Hits Timelines', link: 'https://knowyourmeme.com/memes/elvis', date: 'Sat, 28 Nov 2026 20:01:03 -0500', body: 'Blocked by the keyword list.' }),
  ),
  'https://knowyourmeme.com/editorials.rss': rss(
    item({ guid: 'Editorial-9', title: 'Vote For The Meme Of The Month', link: 'https://knowyourmeme.com/editorials/poll/vote', date: 'Wed, 25 Nov 2026 13:17:50 -0500', body: 'Time to vote.', img: 'https://i.kym-cdn.com/vote.jpg' }),
    item({ guid: 'Editorial-7', title: 'A story without a picture', link: 'https://knowyourmeme.com/editorials/no-picture', date: 'Thu, 26 Nov 2026 10:00:00 -0500', body: 'Left out of the news tab.' }),
    item({ guid: 'Editorial-8', title: 'Not a Know Your Meme link', link: 'https://example.com/elsewhere', date: 'Wed, 25 Nov 2026 13:00:00 -0500', body: 'Dropped.' }),
  ),
  'https://knowyourmeme.com/memes.rss': '<html>oops, not a feed</html>',
};

function stubFetch(calls) {
  return async (url) => {
    calls.push(url);
    if (url in FEEDS) return new Response(FEEDS[url], { status: 200 });
    return new Response('nope', { status: 500 });
  };
}

async function start(kymNews) {
  const db = openDb(':memory:');
  const server = createApp(db, { kymNews }).listen(0);
  await new Promise((r) => server.once('listening', r));
  return { server, base: `http://localhost:${server.address().port}/api` };
}

test('kym rss parsing: entities, first paragraph, image, KYM links only', () => {
  const items = parseRss(FEEDS['https://knowyourmeme.com/newsfeed.rss'] + FEEDS['https://knowyourmeme.com/editorials.rss']);
  assert.equal(items.length, 4); // the example.com link is dropped
  assert.equal(items[0].title, 'It\'s Been 16 Years Since "Man Of Culture"');
  assert.equal(items[0].summary, 'A look back & a laugh.');
  assert.deepEqual(items[0].body, ['A look back & a laugh.', 'Second paragraph.']);
  assert.equal(items[0].image, 'https://i.kym-cdn.com/a.jpg');
  assert.equal(items[0].publishedAt, '2026-11-29T05:07:49.000Z');
  assert.equal(items[2].image, 'https://i.kym-cdn.com/vote.jpg');
  assert.equal(items[3].image, null);

  // Links inside the text don't leave stray spaces; block tags still separate words.
  const [linked] = parseRss(rss(item({ guid: 'g', title: 'T', link: 'https://knowyourmeme.com/x', date: 'Sun, 29 Nov 2026 00:00:00 -0500',
    body: 'Formats like the "&lt;a href=&quot;y&quot;&gt;Jupiter Incident 2011&lt;/a&gt;," and more.&lt;br&gt;Next' })));
  assert.equal(linked.body[0], 'Formats like the "Jupiter Incident 2011," and more. Next');
});

test('news: Know Your Meme stories, newest first, filtered, saved between reads', async () => {
  const calls = [];
  const { server, base } = await start({ fetchFn: stubFetch(calls), checkText: null });
  try {
    const body = await (await fetch(`${base}/news`)).json();
    assert.equal(calls.length, 3); // every feed read once; the broken one doesn't break the rest
    assert.equal(body.source, 'Know Your Meme');
    assert.deepEqual(body.items.map((n) => n.id), ['post:2', 'Editorial-9']); // fetish story blocked, picture-less story left out
    assert.ok(body.items.every((n) => n.image));
    assert.equal(body.items[0].kind, 'news');
    assert.equal(body.items[1].kind, 'editorial');
    assert.ok(body.items[0].link.startsWith('https://knowyourmeme.com/'));
    assert.deepEqual(body.items[0].body, ['A look back & a laugh.', 'Second paragraph.']);

    // A second read within 20 minutes comes from the database, without fetching again.
    const again = await (await fetch(`${base}/news?kind=editorial`)).json();
    assert.equal(calls.length, 3);
    assert.deepEqual(again.items.map((n) => n.id), ['Editorial-9']);
  } finally {
    server.close();
  }
});

test('news: with a content check, flagged stories stay hidden and failures fail closed', async () => {
  let fail = true;
  const checkText = async (text) => {
    if (fail) throw new Error('down');
    return { flagged: text.includes('Meme Of The Month'), categories: [] };
  };
  const { server, base } = await start({ fetchFn: stubFetch([]), checkText });
  try {
    // Check unavailable: nothing is shown yet.
    assert.deepEqual((await (await fetch(`${base}/news`)).json()).items, []);
  } finally {
    server.close();
  }

  fail = false;
  const db = openDb(':memory:');
  const app = createApp(db, { kymNews: { fetchFn: stubFetch([]), checkText } });
  await app.locals.kymNews.refresh();
  const { items } = await app.locals.kymNews.list();
  assert.deepEqual(items.map((n) => n.id), ['post:2']); // the editorial was flagged by the check
});
