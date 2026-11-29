// Player listings: checks that run before a new meme goes live, and the listing itself.
// The route in routes/stocks.js runs these in order, cheapest first, and only calls the paid-for
// (well, rate-limited) moderation API once everything local has passed.
import { config } from './config.js';
import { quoteBuy, round, sharesForAura } from './amm.js';
import { artworkHashes, hammingDistance, SAME_PICTURE_BITS } from './images.js';

export class ListingError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

// ---------------------------------------------------------------- input

export function parseListing(body) {
  const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim();
  const symbol = String(body?.symbol ?? '').trim().toUpperCase();
  const description = String(body?.description ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 40) throw new ListingError('Name must be 3 to 40 characters');
  if (normalizeName(name).length < 2) throw new ListingError('Name needs at least a couple of letters or numbers');
  if (!/^[A-Z0-9]{2,5}$/.test(symbol)) throw new ListingError('Ticker must be 2 to 5 letters or numbers');
  if (description.length > 200) throw new ListingError('Description must be 200 characters or fewer');
  return { name, symbol, description };
}

// ---------------------------------------------------------------- duplicate names

// "Ohio  Index!" -> "ohioindex": lower case, accents and emoji gone, only letters and digits.
export function normalizeName(name) {
  return String(name)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const words = (name) =>
  String(name)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !['the', 'a', 'an', 'of'].includes(w))
    .sort()
    .join(' ');

export function levenshtein(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// 0..1, how alike two names are after normalising. 1 = the same.
export function nameSimilarity(a, b) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y || words(a) === words(b)) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

// Names this close count as the same meme: catches "Rizz Futures" vs "rizz-futures!!" or "Rizz Futurez".
export const SAME_NAME = 0.8;

export function isSameName(a, b) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (x === y || words(a) === words(b)) return true;
  // Short names only clash when identical, or "cat" would block half the market.
  if (Math.min(x.length, y.length) < 4) return false;
  if (nameSimilarity(a, b) >= SAME_NAME) return true;
  // One name inside the other, when it's most of it: "Capybara" vs "Capybaras!!".
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 6 && long.includes(short) && short.length / long.length >= 0.6;
}

// Throws 409 if the ticker or name is taken by any stock, including delisted and retired ones.
export function checkUnique(db, { name, symbol }) {
  const clash = db.prepare('SELECT symbol, name FROM stocks WHERE symbol = ?').get(symbol);
  if (clash) throw new ListingError(`The ticker ${symbol} is taken`, 409, { field: 'symbol' });
  for (const s of db.prepare('SELECT symbol, name FROM stocks').iterate()) {
    if (isSameName(name, s.name) || normalizeName(name) === s.symbol.toLowerCase()) {
      throw new ListingError(`Too close to an existing meme: ${s.name} (${s.symbol})`, 409, { field: 'name', duplicateOf: s.symbol });
    }
  }
}

// ---------------------------------------------------------------- duplicate pictures

export function checkIconUnique(db, hash) {
  for (const s of db.prepare('SELECT symbol, name, icon_hash FROM stocks WHERE icon_hash IS NOT NULL').iterate()) {
    if (hammingDistance(hash, s.icon_hash) <= SAME_PICTURE_BITS) {
      throw new ListingError(`That picture is already used by ${s.name} (${s.symbol})`, 409, { field: 'icon', duplicateOf: s.symbol });
    }
  }
  for (const [file, h] of Object.entries(artworkHashes())) {
    if (hammingDistance(hash, h) <= SAME_PICTURE_BITS) {
      throw new ListingError('That picture is already used by a meme on the market', 409, { field: 'icon', duplicateOf: file });
    }
  }
}

// ---------------------------------------------------------------- limits

export function checkCanList(db, userId) {
  const user = db.prepare('SELECT aura, is_bot FROM users WHERE id = ?').get(userId);
  if (user.is_bot) throw new ListingError('Bots cannot list memes', 403);
  const { n, first } = db
    .prepare(`SELECT COUNT(*) AS n, MIN(created_at) AS first FROM stocks WHERE creator_id = ? AND created_at > datetime('now', '-1 days')`)
    .get(userId);
  if (n >= config.listingsPerDay) {
    const next = new Date(Date.parse(first.replace(' ', 'T') + 'Z') + 86_400_000).toISOString();
    throw new ListingError(`You can list ${config.listingsPerDay} memes a day. Your next slot opens at ${next}`, 429, { retryAt: next });
  }
  if (user.aura < config.listingCost) {
    throw new ListingError(`Listing costs Â${config.listingCost.toLocaleString('en-GB')}. You have Â${round(user.aura, 2).toLocaleString('en-GB')}`);
  }
}

// ---------------------------------------------------------------- the listing

// Opens the pool and spends the listing cost on the creator's first shares. Call inside a transaction.
// The pool starts like a catalogue stock (price x shares of aura opposite `listingPoolShares` shares);
// the creator's buy then goes through the normal AMM maths, with the normal fee, and is logged as a
// trade, so charts, net worth and the leaderboard all see it the same way as any other buy.
export function createListing(db, userId, { name, symbol, description }, icon) {
  const fee = config.tradeFee;
  const price0 = config.listingStartPrice;
  const s0 = config.listingPoolShares;
  const a0 = price0 * s0;
  // The listing cost buys the creator as many whole shares as it pays for, at their exact price.
  const shares = sharesForAura({ aura_reserve: a0, share_reserve: s0 }, config.listingCost, fee, { floor: true });
  const cost = quoteBuy({ aura_reserve: a0, share_reserve: s0 }, shares, fee).aura;
  const s1 = s0 - shares;
  const a1 = a0 + cost;
  const lockedUntil = new Date(Date.now() + config.creatorLockHours * 3_600_000).toISOString();

  const { lastInsertRowid: stockId } = db
    .prepare(`
      INSERT INTO stocks (symbol, name, description, starting_price, aura_reserve, share_reserve, status, creator_id, creator_locked_until, icon, icon_hash)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`)
    .run(symbol, name, description, price0, a1, s1, userId, lockedUntil, icon.webp, icon.hash);
  db.prepare('UPDATE users SET aura = aura - ? WHERE id = ?').run(cost, userId);
  db.prepare('INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis) VALUES (?, ?, ?, ?, ?)').run(
    userId, stockId, shares, cost, shares * price0,
  );
  db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after)
    VALUES (?, ?, 'buy', ?, ?, ?, ?)`).run(userId, stockId, shares, cost, cost / shares, a1 / s1);
  // Listing price first, then the price after the creator's buy, so the chart starts at the listing.
  const insertPrice = db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)');
  const now = Date.now();
  const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');
  insertPrice.run(stockId, price0, sqlTime(now - 1));
  insertPrice.run(stockId, a1 / s1, sqlTime(now));
  return { stockId, shares, lockedUntil };
}
