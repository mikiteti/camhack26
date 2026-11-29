// Meme news from Know Your Meme, through its public RSS feeds. Not tied to the exchange.
//
// Each feed only lists its latest few items (no paging), so stories are saved in the
// kym_news table as they arrive and the list grows over time. Feeds are re-read at most every
// 20 minutes, when someone opens the news.
//
// Content filter: Know Your Meme covers NSFW and grim topics too. A keyword blocklist always runs;
// with an OPENAI_API_KEY each new story's title and excerpt also go through OpenAI's moderation
// check once, and stay hidden until they pass (fails closed, like meme listings).
import { config } from './config.js';
import { judge } from './moderation.js';

export const KYM_FEEDS = [
  { kind: 'news', url: 'https://knowyourmeme.com/newsfeed.rss' },
  { kind: 'editorial', url: 'https://knowyourmeme.com/editorials.rss' },
  { kind: 'meme', url: 'https://knowyourmeme.com/memes.rss' },
];
const REFRESH_MS = 20 * 60_000;
const MAX_SUMMARY = 280;
const MAX_BODY = 3000; // characters of article text kept for the popup; the link has the rest

// Whole words (and a few stems) that keep a story off the page.
const BLOCKED = /\b(nsfw|porn\w*|sex|sexual\w*|nude\w*|naked|hentai|onlyfans|rule ?34|fetish\w*|paraphilia\w*|kink\w*|gore|shoot(er|ing)s?|murder\w*|killed|suicid\w*|rape\w*|nazi\w*|slur\w*|racis\w*|massacre\w*|terroris\w*|abuse\w*)\b/i;
export const isBlocked = (text) => BLOCKED.test(text);

// ---------- RSS parsing (just enough for these feeds) ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
// Block tags become spaces; inline ones (links, bold) vanish so "<a>Meme</a>," stays "Meme,".
const stripTags = (html) =>
  decodeEntities(html.replace(/<\/?(br|p|div|li|ul|ol|h[1-6]|tr|td|center|blockquote)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  if (!m) return '';
  const inner = m[1].trim();
  const cdata = inner.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  return cdata ? cdata[1] : decodeEntities(inner);
}

function shorten(text, max = MAX_SUMMARY) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max).replace(/[,;:.\s]+$/, '') + '…';
}

// -> [{ guid, title, link, summary, body: [paragraph], image, author, publishedAt }]
export function parseRss(xml) {
  const items = [];
  for (const [, block] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const title = stripTags(tag(block, 'title'));
    const link = tag(block, 'link').trim();
    if (!title || !/^https:\/\/(www\.)?knowyourmeme\.com\//.test(link)) continue;
    const html = tag(block, 'description');
    const firstP = html.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const image =
      block.match(/<media:thumbnail[^>]*url="([^"]+)"/)?.[1] ?? html.match(/<img[^>]*src="([^"]+)"/)?.[1] ?? null;
    const published = Date.parse(tag(block, 'pubDate'));
    // Paragraphs of article text, up to MAX_BODY characters (embeds, polls and images dropped).
    const body = [];
    let chars = 0;
    for (const [, p] of html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) {
      const text = stripTags(p);
      if (text.length < 2) continue;
      if (chars + text.length > MAX_BODY) {
        if (!body.length) body.push(shorten(text, MAX_BODY));
        break;
      }
      body.push(text);
      chars += text.length;
    }
    items.push({
      guid: tag(block, 'guid').trim() || link,
      title,
      link,
      summary: shorten(stripTags(firstP ? firstP[1] : html)),
      body,
      image: image && /^https:\/\/i\.kym-cdn\.com\//.test(decodeEntities(image)) ? decodeEntities(image) : null,
      author: stripTags(tag(block, 'author')) || null,
      publishedAt: Number.isFinite(published) ? new Date(published).toISOString() : new Date().toISOString(),
    });
  }
  return items;
}

// ---------- moderation of text only ----------

async function moderateText(text, { apiKey = config.openaiApiKey, fetchFn = fetch } = {}) {
  const res = await fetchFn('https://api.openai.com/v1/moderations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.moderationModel, input: text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`moderation ${res.status}`);
  const result = (await res.json())?.results?.[0];
  if (!result) throw new Error('moderation: no result');
  return judge(result);
}

// ---------- the feed ----------

// `fetchFn` reads the feeds (tests pass a stub). `checkText` is the moderation check, or null to
// use the keyword blocklist only (the default when there's no OpenAI key).
export function createKymNews(db, { fetchFn = fetch, checkText = config.openaiApiKey ? moderateText : null } = {}) {
  const insert = db.prepare(`
    INSERT INTO kym_news (guid, kind, title, link, summary, body, image, author, published_at, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guid) DO UPDATE SET title = excluded.title, summary = excluded.summary, body = excluded.body,
      image = excluded.image, author = excluded.author`); // the content check's verdict is kept
  const pending = db.prepare("SELECT guid, title, summary FROM kym_news WHERE status = 'pending' LIMIT 50");
  const setStatus = db.prepare('UPDATE kym_news SET status = ? WHERE guid = ?');
  const shown = db.prepare(`
    SELECT guid, kind, title, link, summary, body, image, author, published_at FROM kym_news
    WHERE status = 'ok' AND image IS NOT NULL AND (? IS NULL OR kind = ?) ORDER BY published_at DESC LIMIT ?`); // stories without a picture aren't shown
  const count = db.prepare("SELECT COUNT(*) AS n FROM kym_news WHERE status = 'ok' AND image IS NOT NULL");

  let lastRefresh = 0;
  let lastSuccess = null;
  let inFlight = null;

  async function refresh() {
    lastRefresh = Date.now();
    let ok = 0;
    for (const feed of KYM_FEEDS) {
      try {
        const res = await fetchFn(feed.url, {
          headers: { 'User-Agent': 'AuraFarm meme exchange (RSS reader)', Accept: 'application/rss+xml, application/xml' },
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        for (const it of parseRss(await res.text())) {
          const status = isBlocked(`${it.title} ${it.summary}`) ? 'hidden' : checkText ? 'pending' : 'ok';
          insert.run(it.guid, feed.kind, it.title, it.link, it.summary, JSON.stringify(it.body), it.image, it.author, it.publishedAt, status);
        }
        ok++;
      } catch (err) {
        console.error(`Know Your Meme feed ${feed.url} failed:`, err.message);
      }
    }
    if (checkText) {
      for (const p of pending.all()) {
        try {
          const { flagged } = await checkText(`${p.title}\n${p.summary}`);
          setStatus.run(flagged ? 'hidden' : 'ok', p.guid);
        } catch (err) {
          console.error('News moderation failed, will retry:', err.message);
          break; // stays pending (hidden) until the check works
        }
      }
    }
    if (ok) lastSuccess = new Date().toISOString();
  }

  // Re-read the feeds in the background when they're stale. Waits only when there's nothing to show yet.
  async function ensureFresh() {
    if (!inFlight && Date.now() - lastRefresh > REFRESH_MS) {
      inFlight = refresh().finally(() => (inFlight = null));
    }
    if (inFlight && count.get().n === 0) await inFlight;
  }

  return {
    refresh,
    async list({ limit = 30, kind = null } = {}) {
      await ensureFresh();
      return {
        items: shown.all(kind, kind, limit).map((r) => ({
          id: r.guid,
          kind: r.kind,
          title: r.title,
          summary: r.summary,
          body: r.body ? JSON.parse(r.body) : [r.summary].filter(Boolean),
          link: r.link,
          image: r.image,
          author: r.author,
          publishedAt: r.published_at,
        })),
        source: 'Know Your Meme',
        updatedAt: lastSuccess,
      };
    },
  };
}
