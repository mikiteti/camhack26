import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { captchaRequest } from './captcha-fixture.js';
import fs from 'node:fs';
import sharp from 'sharp';
import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { verifyMarket } from '../src/simulate.js';
import { isSameName, normalizeName } from '../src/listing.js';
import { judge, moderate as realModerate } from '../src/moderation.js';
import { reportsNeeded, reportStatus } from '../src/delist.js';
import { retiredSymbols } from '../src/retiredStocks.js';
import { hammingDistance, processIcon } from '../src/images.js';

// ---------------------------------------------------------------- helpers

// A distinct test picture per seed: coloured blocks in a pattern, so each seed hashes differently.
async function picture(seedNum, { size = 300, format = 'png', withExif = false } = {}) {
  let x = seedNum * 2654435761 >>> 0;
  const rand = () => ((x = (x * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const grid = 6;
  const px = Buffer.alloc(grid * grid * 3);
  for (let i = 0; i < px.length; i++) px[i] = Math.floor(rand() * 256);
  let img = sharp(px, { raw: { width: grid, height: grid, channels: 3 } }).resize(size, size, { kernel: 'nearest' });
  if (withExif) img = img.withMetadata({ exif: { IFD0: { Copyright: 'secret camera owner' } } });
  const buf = await (format === 'jpeg' ? img.jpeg({ quality: 70 }) : img.png()).toBuffer();
  return `data:image/${format};base64,${buf.toString('base64')}`;
}

let db, server, base;
let verdict = { flagged: false, categories: [] }; // what the stubbed content check answers
const moderationCalls = [];

before(async () => {
  db = openDb(':memory:');
  seed(db);
  const moderate = async (input) => {
    moderationCalls.push(input);
    return verdict;
  };
  server = createApp(db, { moderate }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

function client() {
  let cookie = '';
  const api = async (method, path, body) => {
    const data = path === '/auth/register' ? captchaRequest(db, body, cookie) : { body, cookie };
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', cookie: data.cookie },
      body: body ? JSON.stringify(data.body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return api;
}

let n = 0;
async function player(name = `player${++n}`) {
  const api = client();
  const r = await api('POST', '/auth/register', { username: name, password: 'password1' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  api.id = r.body.user.id;
  api.username = name;
  return api;
}

const auraOf = (id) => db.prepare('SELECT aura FROM users WHERE id = ?').get(id).aura;
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)), `${a} != ${b}`);

// ---------------------------------------------------------------- listing

let creator, listed;

test('listing a meme costs the listing fee, which buys the creator their first shares', async () => {
  creator = await player('creator');
  const info = await creator('GET', '/stocks/listing-info');
  assert.equal(info.body.cost, config.listingCost);
  assert.equal(info.body.usedToday, 0);
  assert.equal(info.body.moderationEnabled, true);

  const r = await creator('POST', '/stocks', {
    name: 'Sleepy Penguin',
    symbol: 'zzpg',
    description: 'Naps through every market crash.',
    icon: await picture(1, { format: 'jpeg', withExif: true }),
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  listed = r.body.stock;
  assert.equal(listed.symbol, 'ZZPG');
  assert.equal(listed.creator, 'creator');
  assert.equal(listed.iconUrl, '/api/stocks/ZZPG/icon');
  assert.equal(listed.startingPrice, config.listingStartPrice);
  assert.ok(listed.price > listed.startingPrice, 'the creator buy lifts the price');
  assert.ok(listed.price < listed.startingPrice * 1.15);
  // The listing fee buys whole shares, so it costs at most the fee, and less than one share under it.
  assert.ok(Number.isInteger(r.body.shares), `${r.body.shares} shares`);
  const paid = config.startingAura - r.body.aura;
  assert.ok(paid <= config.listingCost && paid > config.listingCost - listed.price, `paid ${paid}`);
  close(auraOf(creator.id), r.body.aura, 1e-4);

  // The content check saw the text and the re-encoded picture.
  const call = moderationCalls.at(-1);
  assert.match(call.text, /Sleepy Penguin \(ZZPG\)/);
  assert.ok(Buffer.isBuffer(call.jpeg));

  // The creator holds shares and the buy is in their trade history.
  const pf = await creator('GET', '/portfolio');
  const h = pf.body.holdings.find((x) => x.symbol === 'ZZPG');
  close(h.shares, r.body.shares, 1e-4);
  // Their portfolio and public profile list the memes they put on the platform.
  assert.deepEqual(pf.body.listed.map((m) => m.symbol), ['ZZPG']);
  assert.equal(pf.body.listed[0].listingPrice, config.listingStartPrice);
  assert.ok(pf.body.listed[0].marketCap > 0 && pf.body.listed[0].holders === 1);
  const profile = await player();
  const theirs = await profile('GET', '/users/creator');
  assert.deepEqual(theirs.body.portfolio.listed.map((m) => m.symbol), ['ZZPG']);
  const mine = await profile('GET', '/portfolio');
  assert.deepEqual(mine.body.listed, []);
  const trades = await creator('GET', '/trades');
  assert.equal(trades.body.trades[0].symbol, 'ZZPG');
  assert.equal(trades.body.trades[0].side, 'buy');
  close(trades.body.trades[0].aura_amount, paid, 1e-4);

  // On the market, with a price chart that starts at the listing price.
  const list = await creator('GET', '/stocks');
  assert.ok(list.body.stocks.some((s) => s.symbol === 'ZZPG'));
  const hist = await creator('GET', '/stocks/ZZPG/history?range=all');
  assert.equal(hist.body.points[0].price, config.listingStartPrice);
  assert.deepEqual(verifyMarket(db), []);
});

test('icons are re-encoded as 256x256 WebP with no metadata', async () => {
  const r = await client()('GET', '/stocks/ZZPG/icon');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/webp');
  const meta = await sharp(r.body).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.width, 256);
  assert.equal(meta.height, 256);
  assert.equal(meta.exif, undefined);
  assert.equal((await client()('GET', '/stocks/CAPY/icon')).status, 404);
});

test("the creator's shares are locked for a while; everyone else trades normally", async () => {
  const sell = await creator('POST', '/stocks/ZZPG/sell', { shares: 1 });
  assert.equal(sell.status, 403);
  assert.match(sell.body.error, /unlock/);
  assert.ok(sell.body.lockedUntil);

  const fan = await player('fan');
  const buy = await fan('POST', '/stocks/ZZPG/buy', { aura: 500 });
  assert.equal(buy.status, 200, JSON.stringify(buy.body));
  const back = await fan('POST', '/stocks/ZZPG/sell', { shares: buy.body.trade.shares });
  assert.equal(back.status, 200);

  // Once the lock has passed, the creator can sell.
  db.prepare("UPDATE stocks SET creator_locked_until = '2000-01-01T00:00:00.000Z' WHERE symbol = 'ZZPG'").run();
  assert.equal((await creator('POST', '/stocks/ZZPG/sell', { shares: 1 })).status, 200);
});

test('input is validated before anything is charged', async () => {
  const p = await player();
  const icon = await picture(2);
  const bad = [
    [{ name: 'ab', symbol: 'ABC', icon }, /Name/],
    [{ name: 'Fine name', symbol: 'TOOLONG', icon }, /Ticker/],
    [{ name: 'Fine name', symbol: 'A-B', icon }, /Ticker/],
    [{ name: 'Fine name', symbol: 'FINE', description: 'x'.repeat(201), icon }, /Description/],
    [{ name: 'Fine name', symbol: 'FINE' }, /icon/],
    [{ name: 'Fine name', symbol: 'FINE', icon: 'data:text/html;base64,PGgxPg==' }, /PNG, JPEG/],
    [{ name: 'Fine name', symbol: 'FINE', icon: `data:image/png;base64,${Buffer.from('not an image').toString('base64')}` }, /couldn't be read/],
  ];
  for (const [body, msg] of bad) {
    const r = await p('POST', '/stocks', body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.match(r.body.error, msg);
  }
  assert.equal((await client()('POST', '/stocks', { name: 'x', symbol: 'X' })).status, 401);
  close(auraOf(p.id), config.startingAura);
});

test('duplicate tickers, names and pictures are refused', async () => {
  const p = await player();
  const fresh = await picture(3);
  const cases = [
    [{ name: 'Totally New', symbol: 'capy' }, 'symbol'], // catalogue ticker, any case
    [{ name: 'Totally New', symbol: 'ZZPG' }, 'symbol'], // player ticker
    [{ name: 'capybara   popularity!!', symbol: 'CAPY2' }, 'name'], // same name, different spacing and case
    [{ name: 'Capybara Populartiy', symbol: 'CAPY3' }, 'name'], // typo
    [{ name: 'Popularity of Capybara', symbol: 'CAPY4' }, 'name'], // words reordered
    [{ name: 'Sleepy Penguin 🐧', symbol: 'SLPG' }, 'name'], // emoji added
    [{ name: 'Rizz', symbol: 'RIZ2' }, 'name'], // an existing ticker as the name
  ];
  for (const [body, field] of cases) {
    const r = await p('POST', '/stocks', { ...body, icon: fresh });
    assert.equal(r.status, 409, body.name);
    assert.equal(r.body.field, field, body.name);
  }

  // The same picture, resized and recompressed as a JPEG.
  const again = await p('POST', '/stocks', { name: 'Different Meme', symbol: 'DIFF', icon: await picture(1, { size: 180, format: 'jpeg' }) });
  assert.equal(again.status, 409);
  assert.equal(again.body.field, 'icon');
  assert.equal(again.body.duplicateOf, 'ZZPG');

  // A catalogue meme's artwork.
  const capy = fs.readFileSync(new URL('../../frontend/public/meme-artwork/photos/capybara.jpg', import.meta.url));
  const art = await p('POST', '/stocks', { name: 'My Original Rodent', symbol: 'MOR', icon: `data:image/jpeg;base64,${capy.toString('base64')}` });
  assert.equal(art.status, 409);
  assert.equal(art.body.field, 'icon');

  // The pre-check the form uses reports the same problems.
  const check = await p('GET', '/stocks/listing-info?name=Capybara%20Popularity&symbol=ohio');
  assert.match(check.body.problems.name, /Capybara Popularity/);
  assert.match(check.body.problems.symbol, /taken/);
  close(auraOf(p.id), config.startingAura);
});

test('memes that fail the content check are refused and cost nothing', async () => {
  const p = await player();
  verdict = { flagged: true, categories: ['harassment'] };
  try {
    const r = await p('POST', '/stocks', { name: 'Something Rude', symbol: 'RUDE', icon: await picture(4) });
    assert.equal(r.status, 422);
    assert.deepEqual(r.body.categories, ['harassment']);
  } finally {
    verdict = { flagged: false, categories: [] };
  }
  close(auraOf(p.id), config.startingAura);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM stocks WHERE symbol = 'RUDE'").get().n, 0);
});

test('listing needs enough aura, is limited per day, and is closed to bots', async () => {
  const poor = await player();
  db.prepare('UPDATE users SET aura = 900 WHERE id = ?').run(poor.id);
  const r = await poor('POST', '/stocks', { name: 'Broke Meme', symbol: 'BRKE', icon: await picture(5) });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /costs/);

  const busy = await player();
  for (let i = 0; i < config.listingsPerDay; i++) {
    const ok = await busy('POST', '/stocks', { name: ['Walrus Tax Season', 'Haunted Toaster', 'Jellyfish Rave', 'Moss Enthusiast'][i], symbol: `BSY${i}`, icon: await picture(10 + i) });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  }
  const more = await busy('POST', '/stocks', { name: 'One Too Many', symbol: 'BSYX', icon: await picture(20) });
  assert.equal(more.status, 429);
  assert.ok(more.body.retryAt);
  assert.equal((await busy('GET', '/stocks/listing-info')).body.usedToday, config.listingsPerDay);

  const bot = await player();
  db.prepare('UPDATE users SET is_bot = 1 WHERE id = ?').run(bot.id);
  assert.equal((await bot('POST', '/stocks', { name: 'Bot Meme', symbol: 'BOTM', icon: await picture(21) })).status, 403);
});

test('with no OpenAI key, listing is switched off instead of unchecked', async () => {
  assert.equal(config.openaiApiKey, '');
  await assert.rejects(realModerate({ text: 'x', jpeg: Buffer.alloc(1) }), (err) => err.status === 503 && /OPENAI_API_KEY/.test(err.message));

  const db2 = openDb(':memory:');
  seed(db2);
  const s2 = createApp(db2).listen(0);
  await new Promise((r) => s2.once('listening', r));
  try {
    const url = `http://localhost:${s2.address().port}/api`;
    const signup = captchaRequest(db2, { username: 'nokey', password: 'password1' });
    const reg = await fetch(`${url}/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: signup.cookie }, body: JSON.stringify(signup.body),
    });
    const cookie = reg.headers.get('set-cookie').split(';')[0];
    const info = await (await fetch(`${url}/stocks/listing-info`, { headers: { cookie } })).json();
    assert.equal(info.moderationEnabled, false);
    const res = await fetch(`${url}/stocks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'Unchecked', symbol: 'UNCH', icon: await picture(6) }),
    });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /OPENAI_API_KEY/);
    assert.equal(db2.prepare("SELECT aura FROM users WHERE username = 'nokey'").get().aura, config.startingAura);
  } finally {
    s2.close();
  }
});

test('the content check sends text and image together and reads the verdict', async () => {
  let sent;
  const fetchFn = async (url, init) => {
    sent = { url, init };
    return new Response(JSON.stringify({ results: [{ flagged: false, categories: { violence: false }, category_scores: { violence: 0.01, sexual: 0.002 } }] }));
  };
  const v = await realModerate({ text: 'Nice meme', jpeg: Buffer.from('jpg') }, { apiKey: 'sk-test', fetchFn });
  assert.deepEqual(v, { flagged: false, categories: [] });
  assert.equal(sent.url, 'https://api.openai.com/v1/moderations');
  assert.equal(sent.init.headers.Authorization, 'Bearer sk-test');
  const body = JSON.parse(sent.init.body);
  assert.equal(body.model, 'omni-moderation-latest');
  assert.equal(body.input[0].text, 'Nice meme');
  assert.match(body.input[1].image_url.url, /^data:image\/jpeg;base64,/);

  // Stricter than OpenAI's own flag: anything at or over the threshold is refused.
  assert.deepEqual(judge({ flagged: false, categories: {}, category_scores: { sexual: 0.6, violence: 0.1 } }), { flagged: true, categories: ['sexual'] });
  assert.equal(judge({ flagged: true, categories: {}, category_scores: {} }).flagged, true);

  // Errors fail closed.
  const down = async () => new Response('nope', { status: 500 });
  await assert.rejects(realModerate({ text: 'x', jpeg: Buffer.alloc(1) }, { apiKey: 'k', fetchFn: down }), (e) => e.status === 503);
});

test('name matching', () => {
  assert.equal(normalizeName('  Ôhio Índex 🌽!! '), 'ohioindex');
  assert.ok(isSameName('Rizz Futures', 'rizz-futures'));
  assert.ok(isSameName('Rizz Futures', 'Rizz Futurez'));
  assert.ok(isSameName('Goose Aggression Index', 'Index: Goose Aggression'));
  assert.ok(isSameName('Capybara', 'Capybaras'));
  assert.ok(!isSameName('Cat', 'Bat'));
  assert.ok(!isSameName('Orange Cat Intelligence', 'Black Cat Clapping'));
  assert.ok(!isSameName('Sigma Male', 'Sigma Grindset'));
});

test('icon hashes survive resizing and recompression but tell pictures apart', async () => {
  const a = await processIcon(Buffer.from((await picture(7)).split(',')[1], 'base64'));
  const b = await processIcon(Buffer.from((await picture(7, { size: 120, format: 'jpeg' })).split(',')[1], 'base64'));
  const c = await processIcon(Buffer.from((await picture(8)).split(',')[1], 'base64'));
  assert.ok(hammingDistance(a.hash, b.hash) <= 8);
  assert.ok(hammingDistance(a.hash, c.hash) > 8);
});

// ---------------------------------------------------------------- reports and delisting

test('reports: one per player, not by the creator or bots, and only traders count', async () => {
  const zzpg = () => db.prepare("SELECT * FROM stocks WHERE symbol = 'ZZPG'").get();
  const r0 = await client()('GET', '/stocks/ZZPG/reports');
  assert.equal(reportStatus(db, zzpg()).reports, 0);
  // Counts and the removal bar are never sent to players.
  assert.deepEqual(Object.keys(r0.body).sort(), ['mine', 'reasons']);
  assert.deepEqual(Object.keys(r0.body.reasons), ['indecent', 'duplicate', 'mean', 'not_meme']);

  assert.equal((await creator('POST', '/stocks/ZZPG/reports', { reason: 'mean' })).status, 400);
  const p = await player();
  assert.equal((await p('POST', '/stocks/ZZPG/reports', { reason: 'spam' })).status, 400);

  // A player who has never traded can report, but it doesn't count towards removal.
  const r1 = await p('POST', '/stocks/ZZPG/reports', { reason: 'mean' });
  assert.equal(r1.status, 201);
  for (const hidden of ['reports', 'needed', 'byReason']) assert.equal(r1.body[hidden], undefined);
  assert.equal(reportStatus(db, zzpg()).reports, 0);
  assert.equal(reportStatus(db, zzpg()).byReason.mean, 1);
  assert.equal((await p('GET', '/stocks/ZZPG/reports')).body.mine, 'mean');

  // After a trade it counts. Reporting again changes the reason instead of adding a report.
  await p('POST', '/stocks/CAPY/buy', { aura: 100 });
  await p('POST', '/stocks/ZZPG/reports', { reason: 'not_meme' });
  const st = reportStatus(db, zzpg());
  assert.equal(st.reports, 1);
  assert.equal(st.byReason.mean, 0);
  assert.equal(st.byReason.not_meme, 1);

  const bot = await player();
  db.prepare('UPDATE users SET is_bot = 1 WHERE id = ?').run(bot.id);
  assert.equal((await bot('POST', '/stocks/ZZPG/reports', { reason: 'mean' })).status, 403);
});

test('enough reports remove the meme and pay every holder their share of the pool', async () => {
  // Holders: the creator, two players and a bot.
  const h1 = await player();
  const h2 = await player();
  const botHolder = await player();
  await h1('POST', '/stocks/ZZPG/buy', { aura: 800 });
  await h2('POST', '/stocks/ZZPG/buy', { aura: 300 });
  await botHolder('POST', '/stocks/ZZPG/buy', { aura: 200 });
  db.prepare('UPDATE users SET is_bot = 1 WHERE id = ?').run(botHolder.id);

  const stock = db.prepare("SELECT * FROM stocks WHERE symbol = 'ZZPG'").get();
  const holdings = db.prepare('SELECT user_id, shares FROM holdings WHERE stock_id = ?').all(stock.id);
  assert.equal(holdings.length, 4);
  const H = holdings.reduce((s, h) => s + h.shares, 0);
  const perShare = stock.aura_reserve / (stock.share_reserve + H);
  const before = new Map(holdings.map((h) => [h.user_id, auraOf(h.user_id)]));

  // Few players per meme, so the minimum applies. One report already counts.
  assert.equal(reportsNeeded(db), config.delistMinReports);
  let last;
  for (let i = 1; i < config.delistMinReports; i++) {
    const reporter = await player();
    await reporter('POST', '/stocks/CAPY/buy', { aura: 50 });
    last = await reporter('POST', '/stocks/ZZPG/reports', { reason: i % 2 ? 'duplicate' : 'mean' });
    assert.equal(last.status, 201);
    assert.equal(last.body.delisted, i + 1 >= config.delistMinReports, `report ${i + 1}`);
  }
  assert.equal(last.body.delisting.holders, 4);
  assert.equal(last.body.delisting.pricePerShare, Math.round(perShare * 1e4) / 1e4);

  // Everyone got shares x A / (S + H), and the total is what the AMM would pay if they all sold.
  let total = 0;
  for (const h of holdings) {
    const paid = auraOf(h.user_id) - before.get(h.user_id);
    close(paid, h.shares * perShare);
    total += paid;
  }
  close(total, stock.aura_reserve - (stock.aura_reserve * stock.share_reserve) / (stock.share_reserve + H));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM holdings WHERE stock_id = ?').get(stock.id).n, 0);

  // Recorded, gone from the market, and closed to trading and further reports.
  const rec = db.prepare('SELECT * FROM delistings WHERE stock_id = ?').get(stock.id);
  assert.equal(rec.reason, 'duplicate');
  assert.equal(rec.holders, 4);
  close(rec.aura_refunded, total);
  const list = await h1('GET', '/stocks');
  assert.ok(!list.body.stocks.some((s) => s.symbol === 'ZZPG'));
  const page = await h1('GET', '/stocks/ZZPG');
  assert.equal(page.body.stock.removed, true);
  assert.equal(page.body.stock.delisting.reason, 'duplicate');
  assert.equal((await h1('POST', '/stocks/ZZPG/buy', { aura: 10 })).status, 410);
  assert.equal((await h1('GET', '/stocks/ZZPG/quote?side=buy&aura=10')).status, 410);
  assert.equal((await h1('POST', '/stocks/ZZPG/reports', { reason: 'mean' })).status, 410);

  // The refund shows up as a sell, so trade history, balances and pools still agree.
  const trades = await h1('GET', '/trades');
  assert.equal(trades.body.trades[0].side, 'sell');
  assert.equal(trades.body.trades[0].symbol, 'ZZPG');
  assert.deepEqual(verifyMarket(db), []);
  const pf = await h1('GET', '/portfolio');
  assert.ok(!pf.body.holdings.some((h) => h.symbol === 'ZZPG'));
});

test('the bar scales with daily players per listed meme, with a floor', async () => {
  const realTraders = () =>
    db.prepare(`SELECT COUNT(DISTINCT t.user_id) AS n FROM trades t JOIN users u ON u.id = t.user_id
      WHERE u.is_bot = 0 AND t.created_at > datetime('now', '-1 days')`).get().n;
  const memes = () =>
    db.prepare(`SELECT COUNT(*) AS n FROM stocks WHERE status = 'active' AND symbol NOT IN (${retiredSymbols.map(() => '?').join(',')})`)
      .get(...retiredSymbols).n;
  const factor = config.delistReportFactor;
  try {
    // Pretend the exchange is busy relative to its catalogue.
    config.delistReportFactor = 1000;
    const expected = Math.ceil((1000 * realTraders()) / memes());
    assert.ok(expected > config.delistMinReports);
    assert.equal(reportsNeeded(db), expected);
    // Another daily player raises it; bots don't.
    const p = await player();
    await p('POST', '/stocks/CAPY/buy', { aura: 500 });
    assert.equal(reportsNeeded(db), Math.ceil((1000 * realTraders()) / memes()));
    assert.ok(reportsNeeded(db) > expected);
    const bot = await player();
    db.prepare('UPDATE users SET is_bot = 1 WHERE id = ?').run(bot.id);
    const before = reportsNeeded(db);
    await bot('POST', '/stocks/CAPY/buy', { aura: 500 });
    assert.equal(reportsNeeded(db), before);
  } finally {
    config.delistReportFactor = factor;
  }
  // With the real factor, a quiet exchange still needs the minimum.
  assert.equal(reportsNeeded(db), config.delistMinReports);
});
