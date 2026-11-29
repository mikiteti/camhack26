// Meme news: made-up stories built on real market data from the last 24 hours.
//  - celebrity / clip: a meme rose 1.5%+ within an hour (up to two stories per meme)
//  - cringe / overexposed: a meme fell 1.5%+ within an hour
//  - potential: lots of trades in the last 2 hours but no big move yet
//  - whale: one of the biggest single trades of the day
//  - listing: a player listed a new meme in the last 3 days
//  - spotlight: a meme explained from its own description, every 6 hours (keeps quiet days full)
//  - wrap: one daily market summary
// Every story has a headline, a one-line blurb, a few paragraphs, a quote and the real numbers
// behind it. Celebrities and people quoted are generic roles, never real people. Text is picked
// by a hash of the story id, so the same event always gets the same story.
import { priceIndex } from './prices.js';
import { retiredPlaceholders, retiredSymbols } from './retiredStocks.js';

const HOUR = 3600_000;
const MIN_MOVE = 1.5; // % within one hour to count as news
const MAX_MOVES = 18;
const WHALE_AURA = 1000; // a single trade this big makes the news

const CELEBS = [
  'A Grammy-winning pop star',
  'A Premier League striker',
  'A late-night talk show host',
  'A tech billionaire',
  'A top Twitch streamer',
  'A reality TV villain',
  'A Hollywood A-lister',
  'An Olympic swimmer',
  'A K-pop idol',
  'A minor royal (allegedly)',
  'A Michelin-star chef',
  'A Formula 1 driver',
];
const SOURCES = ['The Daily Scroll', 'Brainrot Gazette', 'FYP Insider', 'Group Chat Leaks', 'Meme Street Journal', 'The Algorithm Times'];
const PLACES = ['TikTok', 'Instagram Reels', 'YouTube Shorts', 'a Discord server', 'the group chat', 'X'];
const PEOPLE = [
  'Diamond Dave, self-described meme economist',
  'an analyst at Brainrot Capital',
  'a Year 9 student who says they saw it first',
  'a trader who asked to stay anonymous',
  'a group chat admin with 4,000 unread messages',
  'a retired boomer who "gets it now"',
  'a university society treasurer',
  'the intern at a meme page with 2M followers',
];

// {C} celebrity, {c} same in lower case, {N} meme name, {S} symbol, {A} size of the move, {P} platform
const STORIES = {
  celebrity: [
    ['{C} mentions "{N}" on live TV', 'Viewers clip it within seconds. {S} up {A} in an hour.'],
    ['{C} posts "{N}" to 40M followers', 'Caption just says "real". {S} jumps {A}.'],
    ['{C} spotted wearing a "{N}" hoodie', 'Paparazzi photos leak. Buyers pile in, {S} +{A}.'],
    ['{C} references "{N}" in a press conference', 'Journalists confused. Markets are not: {S} +{A}.'],
    ['{C} celebrates a win with the "{N}" pose', 'Replays everywhere by morning. {S} up {A}.'],
    ['{C} sets phone wallpaper to "{N}", fans notice', 'Zoomed-in screenshot goes viral. {S} +{A}.'],
  ],
  clip: [
    ['"{N}" clip hits 10M views on {P}', 'Duets and remixes everywhere. {S} rallies {A}.'],
    ['A dog reenacts "{N}" and the internet loses it', 'Clip goes viral on {P}. {S} climbs {A}.'],
    ['Teacher accidentally plays "{N}" in class', 'A student filmed it. {S} up {A}.'],
    ['"{N}" sound used in 2M {P} videos', 'Trend has legs. {S} pumps {A}.'],
    ['Wedding DJ drops "{N}", guests film everything', 'Footage takes over {P}. {S} +{A}.'],
    ['Grandma\'s "{N}" reaction video breaks {P}', 'Wholesome and unstoppable. {S} up {A}.'],
  ],
  cringe: [
    ['A bank uses "{N}" in an advert', 'Instantly not funny anymore. {S} drops {A}.'],
    ['{C} uses "{N}" wrong in an interview', 'Second-hand embarrassment sweeps the market. {S} −{A}.'],
    ['Your mum shares "{N}" on Facebook', 'Officially over. {S} slides {A}.'],
    ['Politician tries "{N}" to look relatable', 'It did not work. {S} falls {A}.'],
    ['Corporate LinkedIn post explains "{N}"', 'Thought leadership kills the vibe. {S} −{A}.'],
  ],
  overexposed: [
    ['"{N}" is on every {P} feed. People are tired', 'Peak saturation. {S} cools off {A}.'],
    ['Study: 9 in 10 people have seen "{N}" too many times', 'Fatigue sets in. {S} −{A}.'],
    ['"{N}" merch spotted in a supermarket', 'Mainstream = dead. {S} down {A}.'],
    ['Teachers start using "{N}" in lessons', 'Students immediately move on. {S} −{A}.'],
  ],
  potential: [
    ['Clip with "{N}" energy is gaining traction on {P}', 'Not priced in yet, traders say.'],
    ['Unconfirmed: {C} is about to post "{N}"', 'Rumour from {P}. Nobody can verify it.'],
    ['New "{N}" remix bubbling up on {P}', 'Early shares are flying around the group chats.'],
    ['Leaked screenshot shows "{N}" in a viral draft', 'Could be big. Could be nothing.'],
  ],
  whale: [
    ['Whale alert: someone just {V} {W} of "{N}"', 'One trade, one wallet, a lot of aura.'],
    ['Mystery trader {V} {W} of "{N}" in one go', 'Nobody knows who. Everybody has a theory.'],
    ['{W} of "{N}" {V} in a single trade', 'Group chats are calling it insider vibes.'],
  ],
  spotlight: [
  ['Spotlight: what is "{N}", and why are people trading it?', 'Your two-minute explainer on {S}.'],
  ['Meme explained: "{N}"', 'Everything you need to pretend you knew already.'],
  ['Explainer: the "{N}" economy', 'Where it came from and what moves {S}.'],
  ['Know your meme stock: {S}', 'The lore behind "{N}", briefly.'],
  ],
  listing: [
    ['Fresh meme alert: "{N}" hits the exchange', 'Listed by @{U}. Day-one traders are already circling.'],
    ['New listing: @{U} takes "{N}" public', 'The ticker is {S}. The fundamentals are vibes.'],
    ['"{N}" ({S}) is now tradeable', '@{U} rang the bell. Early buyers wanted.'],
  ],
};

// First paragraph: what "happened" off-exchange.
const CONTEXT = {
  celebrity: [
    'It started as a throwaway moment. {C} dropped a "{N}" reference, fans clipped it, and within minutes it was all over {P}. Accounts that had never touched {S} started asking how to buy it.',
    'Nobody expected {c} to know what "{N}" was, let alone use it correctly. The clip went round {P} faster than any official statement could, and the market reacted before anyone fact-checked it.',
    'Representatives for {c} declined to comment, which the internet took as confirmation. "{N}" trended on {P} for most of the hour.',
  ],
  clip: [
    'The original clip was 11 seconds long. By the end of the hour {P} was full of remixes, slowed-down versions and at least one orchestral cover, all built on "{N}".',
    'It is not clear who posted it first, but "{N}" is suddenly the format everyone on {P} is using. Comment sections are just people tagging their friends.',
    'Content creators say "{N}" is the easiest format they have worked with all year. Expect your feed on {P} to be 40% {S} for the next few days.',
  ],
  cringe: [
    'There is a moment in every meme\'s life when the wrong person uses it. For "{N}", that moment came this hour. Screenshots spread on {P} with captions like "it\'s over".',
    'Marketing teams discovered "{N}" this week, and the backlash was immediate. Long-time fans are quietly moving on, and some of them are selling.',
    'The post has since been deleted, but the damage is done. "{N}" now reminds people of something that happened in a work meeting.',
  ],
  overexposed: [
    '"{N}" has been everywhere for days, and the novelty is wearing off. Engagement on {P} is down and the replies have turned sarcastic.',
    'Even people who do not use the internet have heard of "{N}" by now. For a meme, that is usually the top.',
    'Analysts call it "meme fatigue": the same joke, posted too many times, by too many accounts. "{N}" is the latest to hit the wall.',
  ],
  potential: [
    'Nothing has happened yet, and that is the point. Trading in {S} has picked up over the last couple of hours while the price has barely moved. Something is brewing on {P}, or everyone is bored.',
    'A handful of accounts on {P} have started posting "{N}" in new ways. It might fizzle out. It might be the next big format. The order book is getting busy either way.',
  ],
  whale: [
    'One trader just moved {W} through "{N}" in a single trade. That is the kind of size that moves prices on this exchange, and other traders noticed.',
    'Large trades are rare on a meme exchange, which is why this one caught attention. {W} went through {S} in one go, and the group chats immediately started guessing who.',
  ],
  listing: [
    '@{U} listed "{N}" under the ticker {S}. Like every new meme, it starts with no history and no idea where it is going.',
    'The newest meme on the exchange is "{N}", listed by @{U}. New listings tend to swing hard in their first days, in both directions.',
  ],
};


const QUOTES = {
  celebrity: ['Once a celebrity touches a meme, it is up only. Until it isn\'t.', 'I bought before the clip finished playing.', 'This is the most important thing that has happened this week, and I am including the news.'],
  clip: ['The remixes are better than the original. That is how you know it is real.', 'My whole feed is this now. I am not complaining.', 'I have watched it 40 times. Bought more each time.'],
  cringe: ['The moment a brand posts it, I sell. Rule number one.', 'It was fun while it lasted.', 'You cannot un-see a meme in an advert.'],
  overexposed: ['Even my nan sent it to me. Time to get out.', 'Peak meme. Nowhere to go but down.', 'I liked it before it was everywhere.'],
  potential: ['Everyone is whispering about it. Nobody has priced it in.', 'Could be the next big one. Could be nothing. That is the game.', 'I am not saying buy. I am saying I bought.'],
  whale: ['Someone knows something.', 'That is either genius or a cry for help.', 'I check the order book like other people check the weather.'],
  listing: ['Getting in on day one. If it flops, at least I was early.', 'Every meme was new once.', 'I like the ticker. That is my whole thesis.'],
  wrap: ['Another day, another vibe check.', 'The market is just a mood ring with numbers.'],
  spotlight: ['I do my own research. It is mostly scrolling.', 'Understand the meme, understand the price. Or don\'t. It still moves.', 'I explain this one to my parents every Christmas.'],
};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = (list, key, salt = '') => list[hash(key + salt) % list.length];

const fmtA = (n) => `Â${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 })}`;
const fmtPct = (p) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(1)}%`;
const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);

// Fill a template. `v` holds the per-story values.
function filler(key, v) {
  const celeb = pick(CELEBS, key, 'c');
  return (t) =>
    t
      .replaceAll('{C}', celeb)
      .replaceAll('{c}', celeb[0].toLowerCase() + celeb.slice(1))
      .replaceAll('{P}', pick(PLACES, key, 'p'))
      .replaceAll('{N}', v.name ?? '')
      .replaceAll('{S}', v.symbol ?? '')
      .replaceAll('{A}', v.move != null ? `${Math.abs(v.move).toFixed(1)}%` : '')
      .replaceAll('{W}', v.whale ?? '')
      .replaceAll('{V}', v.verb ?? '')
      .replaceAll('{U}', v.user ?? '');
}

// Headline + blurb from STORIES (no repeats while others are free), plus context and a quote.
// `used` holds templates already in this feed.
function story(kind, key, v, used) {
  const fill = filler(key, v);
  let headline;
  let blurb;
  if (STORIES[kind]) {
    const list = STORIES[kind];
    let i = hash(key) % list.length;
    for (let n = 0; n < list.length && used.has(list[i]); n++) i = (i + 1) % list.length;
    used.add(list[i]);
    [headline, blurb] = list[i].map(fill);
  }
  return {
    headline,
    blurb,
    context: CONTEXT[kind] ? fill(pick(CONTEXT[kind], key, 'x')) : null,
    quote: QUOTES[kind] ? { text: pick(QUOTES[kind], key, 'q'), by: pick(PEOPLE, key, 'w') } : null,
    source: pick(SOURCES, key, 's'),
  };
}

// `minRebuildMs`: how long a built feed is served before it is rebuilt.
export function createNewsFeed(db, { minRebuildMs = 5 * 60_000 } = {}) {
  const activeStocks = db.prepare(`
    SELECT id, symbol, name, description, starting_price, created_at, creator_id,
      (SELECT username FROM users WHERE id = stocks.creator_id) AS creator_name
    FROM stocks WHERE status = 'active' AND symbol NOT IN (${retiredPlaceholders})`);
  // Trades per stock per hour (hours since the epoch), for the last day.
  const hourlyTrades = db.prepare(`
    SELECT stock_id, CAST(strftime('%s', created_at) AS INTEGER) / 3600 AS h, COUNT(*) AS n
    FROM trades WHERE created_at >= datetime('now', '-25 hours') GROUP BY stock_id, h`);
  const recentTrades = db.prepare(`
    SELECT stock_id, COUNT(*) AS n FROM trades
    WHERE created_at >= datetime('now', '-2 hours') GROUP BY stock_id`);
  const bigTrades = db.prepare(`
    SELECT id, stock_id, side, shares, aura_amount, price_per_share, created_at FROM trades
    WHERE created_at >= datetime('now', '-1 days') AND aura_amount >= ?
    ORDER BY aura_amount DESC LIMIT 3`);
  const toMs = (t) => Date.parse(t.replace(' ', 'T') + 'Z');
  // The feed is rebuilt every 5 minutes (sooner only when the throttle is turned down, as in tests).
  const dataVersion = db.prepare(
    'SELECT (SELECT COALESCE(MAX(id), 0) FROM trades) || \'-\' || (SELECT COALESCE(MAX(id), 0) FROM price_history) AS v',
  );

  let cache = null;
  return function memeNews(limit = 12) {
    const version = dataVersion.get().v;
    // With bots trading every second the version changes all the time, and a rebuild reads a whole
    // day of trades, so the feed is rebuilt at most every `minRebuildMs` (5 minutes by default).
    const age = cache ? Date.now() - cache.at : Infinity;
    if (cache && age < minRebuildMs) return cache.items.slice(0, limit);
    if (cache && cache.version === version && age < 60_000) return cache.items.slice(0, limit);
    const now = Date.now();
    const prices = priceIndex(db);
    const stocks = activeStocks.all(...retiredSymbols);
    const byId = new Map(stocks.map((s) => [s.id, s]));
    const top = Math.floor(now / HOUR) * HOUR; // start of the current hour
    const tradesIn = new Map(hourlyTrades.all().map((r) => [`${r.stock_id}-${r.h}`, r.n]));
    const priceNow = (s) => prices.priceAt(s.id, now, s.starting_price);
    const dayChange = (s) => {
      const p0 = prices.priceAt(s.id, now - 24 * HOUR, s.starting_price);
      return ((priceNow(s) - p0) / p0) * 100;
    };
    const used = new Set();
    const items = [];

    // 1. Hourly moves: up to two per meme, biggest first.
    const moves = [];
    for (const s of stocks) {
      const hours = [];
      for (let i = 0; i < 24; i++) {
        const start = top - i * HOUR;
        const end = Math.min(start + HOUR, now);
        const p0 = prices.priceAt(s.id, start, s.starting_price);
        const p1 = prices.priceAt(s.id, end, s.starting_price);
        const pct = ((p1 - p0) / p0) * 100;
        if (Math.abs(pct) >= MIN_MOVE) hours.push({ s, start, end, p0, p1, pct });
      }
      hours.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
      moves.push(...hours.slice(0, 2));
    }
    moves.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
    for (const m of moves.slice(0, MAX_MOVES)) {
      const { s, start, end, p0, p1, pct } = m;
      const id = `${s.symbol}-${start}`;
      const kind = pct > 0 ? (hash(id) % 2 ? 'celebrity' : 'clip') : hash(id) % 3 ? 'cringe' : 'overexposed';
      const trades = tradesIn.get(`${s.id}-${Math.floor(start / HOUR)}`) ?? 0;
      const day = dayChange(s);
      const st = story(kind, id, { name: s.name, symbol: s.symbol, move: pct }, used);
      items.push({
        id,
        kind,
        symbol: s.symbol,
        name: s.name,
        headline: st.headline,
        blurb: st.blurb,
        body: [
          st.context,
          `${s.symbol} went from ${fmtA(p0)} to ${fmtA(p1)} between ${hhmm(start)} and ${hhmm(end)} UTC` +
            (trades ? `, on ${trades} trade${trades === 1 ? '' : 's'}.` : '.') +
            ` It is now at ${fmtA(priceNow(s))}, ${fmtPct(day)} over the last 24 hours.`,
        ],
        quote: st.quote,
        stats: [
          { label: 'Move', value: fmtPct(pct) },
          { label: 'Price', value: `${fmtA(p0)} → ${fmtA(p1)}` },
          { label: 'Trades that hour', value: String(trades) },
          { label: '24h', value: fmtPct(day) },
        ],
        source: st.source,
        changePercent: Math.round(pct * 10) / 10,
        at: new Date(Math.min(start + 20 * 60_000 + (hash(id) % 30) * 60_000, now)).toISOString(),
      });
    }

    // 2. Meme potential: busy in the last 2 hours but no move in the news.
    const moved = new Set(moves.slice(0, MAX_MOVES).map((m) => m.s.id));
    const busy = recentTrades
      .all()
      .filter((t) => !moved.has(t.stock_id) && t.n >= 2 && byId.has(t.stock_id))
      .sort((a, b) => b.n - a.n)
      .slice(0, 4);
    for (const t of busy) {
      const s = byId.get(t.stock_id);
      const id = `${s.symbol}-potential-${top}`;
      const day = dayChange(s);
      const potential = Math.min(97, 50 + t.n * 4 + (hash(id) % 10));
      const st = story('potential', id, { name: s.name, symbol: s.symbol }, used);
      items.push({
        id,
        kind: 'potential',
        symbol: s.symbol,
        name: s.name,
        headline: st.headline,
        blurb: st.blurb,
        body: [
          st.context,
          `${t.n} trades in ${s.symbol} over the last 2 hours, and the price is ${fmtA(priceNow(s))} (${fmtPct(day)} over 24 hours). Our completely unscientific meme potential score puts it at ${potential}%.`,
        ],
        quote: st.quote,
        stats: [
          { label: 'Meme potential', value: `${potential}%` },
          { label: 'Trades, last 2h', value: String(t.n) },
          { label: 'Price', value: fmtA(priceNow(s)) },
          { label: '24h', value: fmtPct(day) },
        ],
        source: st.source,
        potential,
        changePercent: null,
        at: new Date(now - (hash(id) % 50) * 60_000).toISOString(),
      });
    }

    // 3. Whale trades: the day's biggest single trades. Traders stay anonymous.
    for (const t of bigTrades.all(WHALE_AURA)) {
      const s = byId.get(t.stock_id);
      if (!s) continue;
      const id = `whale-${t.id}`;
      const whale = fmtA(t.aura_amount);
      const verb = t.side === 'buy' ? 'pumped' : 'dumped';
      const st = story('whale', id, { name: s.name, symbol: s.symbol, whale, verb }, used);
      items.push({
        id,
        kind: 'whale',
        symbol: s.symbol,
        name: s.name,
        headline: st.headline,
        blurb: st.blurb,
        body: [
          st.context,
          `The trade ${t.side === 'buy' ? 'bought' : 'sold'} ${t.shares.toLocaleString('en-GB', { maximumFractionDigits: 3 })} shares at about ${fmtA(t.price_per_share)} each, at ${hhmm(toMs(t.created_at))} UTC. ${s.symbol} is now at ${fmtA(priceNow(s))}.`,
        ],
        quote: st.quote,
        stats: [
          { label: 'Trade size', value: whale },
          { label: 'Side', value: t.side === 'buy' ? 'Pump (buy)' : 'Dump (sell)' },
          { label: 'Shares', value: t.shares.toLocaleString('en-GB', { maximumFractionDigits: 3 }) },
          { label: 'Price now', value: fmtA(priceNow(s)) },
        ],
        source: st.source,
        changePercent: null,
        at: new Date(toMs(t.created_at)).toISOString(),
      });
    }

    // 4. New listings by players in the last 3 days.
    const listed = stocks
      .filter((s) => s.creator_id && now - toMs(s.created_at) < 72 * HOUR)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 3);
    for (const s of listed) {
      const id = `listing-${s.symbol}`;
      const st = story('listing', id, { name: s.name, symbol: s.symbol, user: s.creator_name ?? 'someone' }, used);
      const change = ((priceNow(s) - s.starting_price) / s.starting_price) * 100;
      items.push({
        id,
        kind: 'listing',
        symbol: s.symbol,
        name: s.name,
        headline: st.headline,
        blurb: st.blurb,
        body: [st.context, `It listed at ${fmtA(s.starting_price)} and is now at ${fmtA(priceNow(s))}, ${fmtPct(change)} since listing.`],
        quote: st.quote,
        stats: [
          { label: 'Listed at', value: fmtA(s.starting_price) },
          { label: 'Price now', value: fmtA(priceNow(s)) },
          { label: 'Since listing', value: fmtPct(change) },
          { label: 'Listed by', value: `@${s.creator_name ?? 'someone'}` },
        ],
        source: st.source,
        changePercent: Math.round(change * 10) / 10,
        at: new Date(toMs(s.created_at)).toISOString(),
      });
    }

    // 5. Spotlight: one meme every 6 hours, the last four slots, so there are always four.
    // Each slot's meme is picked by a hash of the slot time; memes already in the news are skipped,
    // and a slot whose publish time hasn't come yet is skipped too.
    const inNews = new Set(items.map((n) => n.symbol));
    const SLOT = 6 * HOUR;
    const pool = stocks.filter((s) => s.description);
    for (let k = 0, shown = 0; k < 6 && shown < 4 && pool.length; k++) {
      const slot = Math.floor(now / SLOT) * SLOT - k * SLOT;
      const slotKey = new Date(slot).toISOString().slice(0, 13);
      const ranked = [...pool].sort((a, b) => hash(slotKey + a.symbol) - hash(slotKey + b.symbol));
      const at = slot + (hash(slotKey) % 50) * 60_000;
      if (at > now) continue; // this slot's story isn't out yet
      const s = ranked.find((x) => !inNews.has(x.symbol));
      if (!s) break;
      inNews.add(s.symbol);
      shown++;
      const id = `spotlight-${slotKey}-${s.symbol}`;
      const st = story('spotlight', id, { name: s.name, symbol: s.symbol }, used);
      const day = dayChange(s);
      const since = ((priceNow(s) - s.starting_price) / s.starting_price) * 100;
      items.push({
        id,
        kind: 'spotlight',
        symbol: s.symbol,
        name: s.name,
        headline: st.headline,
        blurb: st.blurb,
        body: [
          `"${s.name}" trades under the ticker ${s.symbol}. ${s.description}`,
          `It listed at ${fmtA(s.starting_price)} and trades at ${fmtA(priceNow(s))} today: ${fmtPct(since)} since listing and ${fmtPct(day)} over the last 24 hours.`,
        ],
        quote: st.quote,
        stats: [
          { label: 'Price', value: fmtA(priceNow(s)) },
          { label: '24h', value: fmtPct(day) },
          { label: 'Since listing', value: fmtPct(since) },
          { label: 'Listed at', value: fmtA(s.starting_price) },
        ],
        source: st.source,
        changePercent: Math.round(day * 10) / 10,
        at: new Date(at).toISOString(),
      });
    }

    // 6. Daily market wrap.
    if (stocks.length) {
      const changes = stocks.map((s) => ({ s, pct: dayChange(s) })).sort((a, b) => b.pct - a.pct);
      const up = changes.filter((c) => c.pct > 0.05);
      const down = changes.filter((c) => c.pct < -0.05).reverse();
      const lead = [...changes].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))[0];
      const list = (cs) => cs.slice(0, 3).map((c) => `${c.s.symbol} ${fmtPct(c.pct)}`).join(', ');
      const id = `wrap-${new Date(now).toISOString().slice(0, 10)}`;
      const mood = up.length > down.length * 2 ? 'Green across the board' : down.length > up.length * 2 ? 'A rough day for memes' : 'A mixed day for memes';
      items.push({
        id,
        kind: 'wrap',
        symbol: lead.s.symbol,
        name: lead.s.name,
        headline: `Market wrap: ${mood.toLowerCase()}, ${lead.s.symbol} leads at ${fmtPct(lead.pct)}`,
        blurb: `${up.length} memes up, ${down.length} down over the last 24 hours.`,
        body: [
          `${mood}. Of ${stocks.length} memes listed, ${up.length} rose and ${down.length} fell over the last 24 hours. The biggest mover was "${lead.s.name}" (${lead.s.symbol}) at ${fmtPct(lead.pct)}.`,
          up.length ? `Top risers: ${list(up)}.` : 'Nothing rose meaningfully today.',
          down.length ? `Biggest fallers: ${list(down)}.` : 'Nothing fell meaningfully either. Suspiciously calm.',
        ],
        quote: { text: pick(QUOTES.wrap, id, 'q'), by: pick(PEOPLE, id, 'w') },
        stats: [
          { label: 'Memes up', value: String(up.length) },
          { label: 'Memes down', value: String(down.length) },
          { label: 'Biggest mover', value: `${lead.s.symbol} ${fmtPct(lead.pct)}` },
          { label: 'Memes listed', value: String(stocks.length) },
        ],
        source: 'Meme Street Journal',
        changePercent: Math.round(lead.pct * 10) / 10,
        at: new Date(top).toISOString(),
      });
    }

    for (const item of items) item.body = item.body.filter(Boolean);
    items.sort((a, b) => b.at.localeCompare(a.at));
    cache = { at: Date.now(), version, items };
    return items.slice(0, limit);
  };
}
