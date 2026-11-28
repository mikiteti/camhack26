// Meme news: made-up stories that explain real price moves. Every story is tied to an actual
// move in the last 24 hours (a celebrity shout-out for a spike, a cringe brand post for a crash),
// and "meme potential" clips flag memes that are getting traded a lot but haven't moved yet.
// Celebrities are generic roles, never real people. Text is picked by a hash of the story id,
// so the same move always gets the same story.
import { priceIndex } from './prices.js';
import { retiredPlaceholders, retiredSymbols } from './retiredStocks.js';

const HOUR = 3600_000;
const MIN_MOVE = 3; // % in one hour to count as news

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

// {C} celebrity, {N} meme name, {A} size of the move, {P} platform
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
};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = (list, key, salt = '') => list[hash(key + salt) % list.length];

// `used` holds templates already in this feed, so two stories never share one while others are free.
function story(kind, key, stock, move, used) {
  const list = STORIES[kind];
  let i = hash(key) % list.length;
  for (let n = 0; n < list.length && used.has(list[i]); n++) i = (i + 1) % list.length;
  used.add(list[i]);
  const [title, blurb] = list[i];
  const fill = (t) =>
    t
      .replaceAll('{C}', pick(CELEBS, key, 'c'))
      .replaceAll('{P}', pick(PLACES, key, 'p'))
      .replaceAll('{N}', stock.name)
      .replaceAll('{S}', stock.symbol)
      .replaceAll('{A}', `${Math.abs(move).toFixed(1)}%`);
  return { headline: fill(title), blurb: fill(blurb), source: pick(SOURCES, key, 's') };
}

export function createNewsFeed(db) {
  const activeStocks = db.prepare(
    `SELECT id, symbol, name, starting_price FROM stocks WHERE status = 'active' AND symbol NOT IN (${retiredPlaceholders})`,
  );
  const recentTrades = db.prepare(`
    SELECT stock_id, COUNT(*) AS n FROM trades
    WHERE created_at >= datetime('now', '-2 hours') GROUP BY stock_id`);

  let cache = null;
  return function memeNews(limit = 12) {
    if (cache && Date.now() - cache.at < 15_000) return cache.items.slice(0, limit);
    const now = Date.now();
    const prices = priceIndex(db);
    const stocks = activeStocks.all(...retiredSymbols);
    const top = Math.floor(now / HOUR) * HOUR; // start of the current hour

    // The biggest one-hour move per stock over the last 24 hours.
    const moves = [];
    for (const s of stocks) {
      let best = null;
      for (let i = 0; i < 24; i++) {
        const start = top - i * HOUR;
        const end = Math.min(start + HOUR, now);
        const p0 = prices.priceAt(s.id, start, s.starting_price);
        const p1 = prices.priceAt(s.id, end, s.starting_price);
        const pct = ((p1 - p0) / p0) * 100;
        if (!best || Math.abs(pct) > Math.abs(best.pct)) best = { pct, start };
      }
      if (best && Math.abs(best.pct) >= MIN_MOVE) moves.push({ s, ...best });
    }
    moves.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));

    const used = new Set();
    const items = moves.slice(0, 10).map(({ s, pct, start }) => {
      const id = `${s.symbol}-${start}`;
      const up = pct > 0;
      const kind = up ? (hash(id) % 2 ? 'celebrity' : 'clip') : hash(id) % 3 ? 'cringe' : 'overexposed';
      return {
        id,
        kind,
        symbol: s.symbol,
        name: s.name,
        ...story(kind, id, s, pct, used),
        changePercent: Math.round(pct * 10) / 10,
        at: new Date(Math.min(start + 20 * 60_000 + (hash(id) % 30) * 60_000, now)).toISOString(),
      };
    });

    // Meme potential: busy in the last 2 hours but no big move yet.
    const moved = new Set(moves.map((m) => m.s.id));
    const busy = recentTrades
      .all()
      .filter((t) => !moved.has(t.stock_id) && t.n >= 3)
      .sort((a, b) => b.n - a.n)
      .slice(0, 3);
    const byId = new Map(stocks.map((s) => [s.id, s]));
    for (const t of busy) {
      const s = byId.get(t.stock_id);
      if (!s) continue;
      const id = `${s.symbol}-potential-${top}`;
      items.push({
        id,
        kind: 'potential',
        symbol: s.symbol,
        name: s.name,
        ...story('potential', id, s, 0, used),
        potential: Math.min(97, 55 + t.n * 3 + (hash(id) % 10)),
        changePercent: null,
        at: new Date(now - (hash(id) % 50) * 60_000).toISOString(),
      });
    }

    items.sort((a, b) => b.at.localeCompare(a.at));
    cache = { at: Date.now(), items };
    return items.slice(0, limit);
  };
}
