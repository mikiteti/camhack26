import { Router } from 'express';
import { transaction } from '../db.js';
import { config } from '../config.js';
import { requireAuth } from '../auth.js';
import { isRetired, retiredPlaceholders, retiredSymbols } from '../retiredStocks.js';
import { quoteBuy, quoteSell, sharesForAura, sharesForPayout, spotPrice, round, AmmError } from '../amm.js';
import { buyShares, sellShares, checkTradeSize } from '../trade.js';
import { moderate as defaultModerate } from '../moderation.js';
import { decodeDataUrl, processIcon } from '../images.js';
import { checkCanList, checkIconUnique, checkUnique, createListing, ListingError, parseListing } from '../listing.js';
import { fileReport, REPORT_REASONS } from '../delist.js';
import { maintainShortsForStock, openShort, previewShort } from '../shorts.js';

const DELISTED = 'This meme was removed after reports. Holders were paid out in aura.';

const RANGES = {
  '1h': '-1 hours',
  '24h': '-1 days',
  '7d': '-7 days',
  '30d': '-30 days',
};

export function stockRoutes(db, { moderate = defaultModerate } = {}) {
  const r = Router();
  // Every column but the icon itself (served separately), plus:
  // `held`: shares owned by traders. Together with the pool's shares, that's every share in existence.
  const COLS = `id, symbol, name, description, starting_price, aura_reserve, share_reserve, created_at, status,
    creator_id, creator_locked_until, delisted_at, icon_hash IS NOT NULL AS has_icon,
    (SELECT username FROM users WHERE id = stocks.creator_id) AS creator_name,
    (SELECT COALESCE(SUM(h.shares), 0) FROM holdings h WHERE h.stock_id = stocks.id) AS held,
    (SELECT COALESCE(SUM(p.shares), 0) FROM short_positions p WHERE p.stock_id = stocks.id AND p.status = 'OPEN') AS short_interest`;
  const getStock = db.prepare(`SELECT ${COLS} FROM stocks WHERE symbol = ?`);
  const lastDelisting = db.prepare('SELECT reason, holders, shares, aura_refunded, created_at FROM delistings WHERE stock_id = ? ORDER BY id DESC LIMIT 1');
  const lastPriceADayAgo = db.prepare(`
    SELECT price FROM price_history
    WHERE stock_id = ? AND recorded_at <= datetime('now', '-1 days')
    ORDER BY recorded_at DESC LIMIT 1`);
  const firstPrice = db.prepare('SELECT price FROM price_history WHERE stock_id = ? ORDER BY recorded_at ASC LIMIT 1');
  // Reference price for "24h change": the last price over a day ago, or the listing price for newer stocks.
  const price24hAgo = (stockId) => (lastPriceADayAgo.get(stockId) ?? firstPrice.get(stockId))?.price;

  const findStock = (req, res) => {
    const stock = getStock.get(String(req.params.symbol));
    if (!stock) res.status(404).json({ error: 'No stock with that symbol' });
    return stock;
  };

  // List active stocks with their current price and 24h change.
  // Every open page polls this, so the answer is shared until a trade happens (a new price point)
  // or 5 s pass (so the 24h reference keeps sliding).
  const lastPricePoint = db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM price_history');
  const activeStocks = db.prepare(`
    SELECT ${COLS} FROM stocks WHERE status = 'active' AND symbol NOT IN (${retiredPlaceholders}) ORDER BY symbol`);
  let listCache = null;
  r.get('/', (_req, res) => {
    const key = lastPricePoint.get().id;
    if (!listCache || listCache.key !== key || Date.now() - listCache.at > 5000) {
      const stocks = activeStocks.all(...retiredSymbols);
      listCache = { key, at: Date.now(), body: JSON.stringify({ stocks: stocks.map((s) => publicStock(s, price24hAgo(s.id))) }) };
    }
    res.type('json').send(listCache.body);
  });

  // ---- Listing a new meme. See docs/API.md "Listing a meme".

  // What listing costs and whether you can right now. ?name=&symbol= also checks those for clashes.
  r.get('/listing-info', (req, res) => {
    const used = req.user
      ? db.prepare(`SELECT COUNT(*) AS n FROM stocks WHERE creator_id = ? AND created_at > datetime('now', '-1 days')`).get(req.user.id).n
      : 0;
    const problems = {};
    const name = String(req.query.name ?? '').trim();
    const symbol = String(req.query.symbol ?? '').trim().toUpperCase();
    try {
      if (symbol) checkUnique(db, { name: '\u0000', symbol });
    } catch (err) {
      problems.symbol = err.message;
    }
    try {
      if (name) checkUnique(db, { name, symbol: '\u0000' });
    } catch (err) {
      problems.name = err.message;
    }
    res.json({
      cost: config.listingCost,
      startPrice: config.listingStartPrice,
      poolShares: config.listingPoolShares,
      perDay: config.listingsPerDay,
      usedToday: used,
      lockHours: config.creatorLockHours,
      moderationEnabled: !!config.openaiApiKey || moderate !== defaultModerate,
      problems,
    });
  });

  r.post('/', requireAuth, async (req, res) => {
    const fields = parseListing(req.body);
    // Cheap checks first; the moderation call only happens once everything local has passed.
    checkCanList(db, req.user.id);
    checkUnique(db, fields);
    const icon = await processIcon(decodeDataUrl(req.body?.icon));
    checkIconUnique(db, icon.hash);
    const verdict = await moderate({
      text: `${fields.name} (${fields.symbol})\n${fields.description}`,
      jpeg: icon.jpeg,
    });
    if (verdict.flagged) {
      throw new ListingError(
        `This meme didn't pass the content check (${verdict.categories.join(', ') || 'flagged'}). Try a different picture or wording.`,
        422,
        { categories: verdict.categories },
      );
    }
    const result = transaction(db, () => {
      // Again inside the transaction: someone may have listed the same thing during the check.
      checkCanList(db, req.user.id);
      checkUnique(db, fields);
      checkIconUnique(db, icon.hash);
      return createListing(db, req.user.id, fields, icon);
    });
    const stock = getStock.get(fields.symbol);
    const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
    res.status(201).json({ stock: publicStock(stock), shares: round(result.shares), aura: round(aura, 2) });
  });

  r.get('/:symbol', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const body = publicStock(stock, price24hAgo(stock.id));
    if (stock.status === 'delisted') {
      const d = lastDelisting.get(stock.id);
      if (d) {
        body.delisting = {
          reason: d.reason,
          holders: d.holders,
          shares: round(d.shares),
          auraRefunded: round(d.aura_refunded, 2),
          at: toIso(d.created_at),
        };
      }
    }
    res.json({ stock: body });
  });

  // The uploaded icon of a player-listed meme (256x256 WebP).
  const getIcon = db.prepare('SELECT icon, icon_hash FROM stocks WHERE symbol = ?');
  r.get('/:symbol/icon', (req, res) => {
    const row = getIcon.get(String(req.params.symbol));
    if (!row?.icon) return res.status(404).json({ error: 'No icon for that stock' });
    const etag = `"${row.icon_hash}"`;
    res.set({ 'Cache-Control': 'public, max-age=86400', ETag: etag, 'X-Content-Type-Options': 'nosniff' });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.type('image/webp').send(Buffer.from(row.icon));
  });

  // ---- Reports. See docs/API.md "Reports and delisting".

  // Report counts and the removal bar are kept private, so nobody can see how close a meme is.
  r.get('/:symbol/reports', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const mine = req.user
      ? db.prepare('SELECT reason FROM stock_reports WHERE stock_id = ? AND user_id = ?').get(stock.id, req.user.id)?.reason ?? null
      : null;
    res.json({ reasons: REPORT_REASONS, mine });
  });

  r.post('/:symbol/reports', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const reason = String(req.body?.reason ?? '');
    if (!Object.hasOwn(REPORT_REASONS, reason)) {
      return res.status(400).json({ error: `reason must be one of ${Object.keys(REPORT_REASONS).join(', ')}` });
    }
    if (stock.status === 'delisted') return res.status(410).json({ error: 'This meme has already been removed' });
    if (stock.creator_id === req.user.id) return res.status(400).json({ error: "You can't report your own meme" });
    const me = db.prepare('SELECT is_bot FROM users WHERE id = ?').get(req.user.id);
    if (me.is_bot) return res.status(403).json({ error: 'Bots cannot report memes' });
    const result = transaction(db, () => fileReport(db, getStock.get(stock.symbol), req.user.id, reason));
    const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
    res.status(201).json({
      mine: reason,
      delisted: result.delisted,
      delisting: result.delisting ?? null,
      aura: round(aura, 2),
    });
  });

  // Price history for graphs. ?range=1h|24h|7d|30d|all (default 24h)
  r.get('/:symbol/history', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const range = String(req.query.range ?? '24h');
    if (range !== 'all' && !RANGES[range]) {
      return res.status(400).json({ error: `range must be one of ${[...Object.keys(RANGES), 'all'].join(', ')}` });
    }
    let points;
    if (range === 'all') {
      points = db
        .prepare('SELECT price, recorded_at FROM price_history WHERE stock_id = ? ORDER BY recorded_at')
        .all(stock.id);
    } else {
      const { start } = db.prepare(`SELECT strftime('%Y-%m-%d %H:%M:%f', 'now', ?) AS start`).get(RANGES[range]);
      points = db
        .prepare('SELECT price, recorded_at FROM price_history WHERE stock_id = ? AND recorded_at >= ? ORDER BY recorded_at')
        .all(stock.id, start);
      // Start the line with the price as it stood when the range began, so the chart's
      // first-to-last change matches the 24h change shown next to it.
      const before = db
        .prepare('SELECT price FROM price_history WHERE stock_id = ? AND recorded_at < ? ORDER BY recorded_at DESC, id DESC LIMIT 1')
        .get(stock.id, start);
      if (before) points.unshift({ price: before.price, recorded_at: start });
    }
    res.json({
      symbol: stock.symbol,
      range,
      points: points.map((p) => ({ price: round(p.price), time: toIso(p.recorded_at) })),
    });
  });

  // Preview a trade without doing it. ?side=buy|sell&shares=10
  r.get('/:symbol/quote', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const side = req.query.side;
    if (side !== 'buy' && side !== 'sell') return res.status(400).json({ error: 'side must be buy or sell' });
    if (stock.status === 'delisted') return res.status(410).json({ error: DELISTED });
    if (side === 'buy' && isRetired(stock.symbol)) return res.status(403).json({ error: 'This listing is closed to new purchases.' });
    // Buys can be priced by the aura you spend, sells by the aura you want back.
    const shares =
      req.query.aura == null
        ? parseShares(req.query.shares)
        : side === 'buy'
          ? sharesFromAura(stock, req.query.aura)
          : sharesForAuraBack(stock, req.query.aura);
    checkTradeSize(stock, shares);
    const q = side === 'buy' ? quoteBuy(stock, shares, config.tradeFee) : quoteSell(stock, shares, config.tradeFee);
    res.json({ quote: publicQuote(stock, q) });
  });

  r.get('/:symbol/short/quote', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (stock) res.json({ quote: previewShort(db, stock, req.user.id, parseShares(req.query.shares)) });
  });

  r.post('/:symbol/short', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const minEntryPrice = req.body?.minEntryPrice;
    const maxCollateral = req.body?.maxCollateral;
    if (!Number.isFinite(minEntryPrice) || minEntryPrice <= 0 || !Number.isFinite(maxCollateral) || maxCollateral <= 0) {
      throw new AmmError('Confirm the entry price and collateral first.');
    }
    res.status(201).json(openShort(db, stock.id, req.user.id, parseShares(req.body?.shares), { minEntryPrice, maxCollateral }));
  });

  r.post('/:symbol/buy', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    if (stock.status === 'delisted') return res.status(410).json({ error: DELISTED });
    if (isRetired(stock.symbol)) return res.status(403).json({ error: 'This listing is closed to new purchases.' });
    const result = transaction(db, () => {
      maintainShortsForStock(db, stock.id, Date.now());
      const fresh = getStock.get(stock.symbol); // re-read inside the transaction
      if (fresh.status === 'delisted') throw Object.assign(new AmmError(DELISTED), { status: 410 });
      // Buy either a number of shares, or as many shares as an aura amount pays for.
      let shares = req.body?.aura != null ? sharesFromAura(fresh, req.body.aura) : parseShares(req.body?.shares);
      if (req.body?.aura != null && shares > 1) {
        // Rounding to the nearest share can go a little over what you have: then buy one fewer.
        const { aura: have } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
        if (quoteBuy(fresh, shares, config.tradeFee).aura > have) shares -= 1;
      }
      const { q, aura } = buyShares(db, req.user.id, fresh, shares);
      return { trade: publicQuote(fresh, q), aura: round(aura, 2) };
    });
    res.json(result);
  });

  r.post('/:symbol/sell', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    if (stock.status === 'delisted') return res.status(410).json({ error: DELISTED });
    // A meme's creator can't sell any of it straight after listing, so they can't list, pump and dump.
    if (stock.creator_id === req.user.id && stock.creator_locked_until && Date.parse(stock.creator_locked_until) > Date.now()) {
      return res.status(403).json({
        error: `Your shares in your own meme unlock at ${stock.creator_locked_until}`,
        lockedUntil: stock.creator_locked_until,
      });
    }

    const result = transaction(db, () => {
      maintainShortsForStock(db, stock.id, Date.now());
      const fresh = getStock.get(stock.symbol);
      // Sell either a number of shares, or as few shares as pay out an aura amount.
      const byAura = req.body?.aura != null;
      const shares = byAura ? sharesForAuraBack(fresh, req.body.aura) : parseShares(req.body?.shares);
      const { q, aura } = sellShares(db, req.user.id, fresh, shares, { byAura });
      return { trade: publicQuote(fresh, q), aura: round(aura, 2) };
    });
    res.json(result);
  });

  return r;
}

function sharesFromAura(stock, raw) {
  const aura = Number(raw);
  if (!Number.isFinite(aura) || aura <= 0) throw new AmmError('aura must be a positive number');
  const shares = sharesForAura(stock, aura, config.tradeFee);
  if (!(shares >= 1)) throw new AmmError('That is not enough aura for a single share');
  return shares;
}

function sharesForAuraBack(stock, raw) {
  const aura = Number(raw);
  if (!Number.isFinite(aura) || aura <= 0) throw new AmmError('aura must be a positive number');
  const shares = sharesForPayout(stock, aura, config.tradeFee);
  if (!Number.isFinite(shares)) throw new AmmError(`The ${stock.symbol} pool can't pay out that much`);
  return shares;
}

export function parseShares(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new AmmError('shares must be a positive number');
  if (!Number.isSafeInteger(n)) throw new AmmError('shares must be a whole number');
  return n;
}

export function publicStock(s, referencePrice) {
  const price = spotPrice(s);
  const ref = referencePrice ?? s.starting_price;
  return {
    id: s.id,
    symbol: s.symbol,
    name: s.name,
    description: s.description,
    // `delisted`: closed to new buys (retired catalogue stocks, and removed memes).
    delisted: isRetired(s.symbol) || s.status === 'delisted',
    // `removed`: taken down after reports; holders were paid out and the pool is closed.
    status: s.status ?? 'active',
    removed: s.status === 'delisted',
    iconUrl: s.has_icon ? `/api/stocks/${encodeURIComponent(s.symbol)}/icon` : null,
    creator: s.creator_name ?? null,
    creatorLockedUntil: s.creator_locked_until ?? null,
    creatorLocked: !!s.creator_locked_until && Date.parse(s.creator_locked_until) > Date.now(),
    listedAt: s.created_at ? toIso(s.created_at) : null,
    price: round(price),
    startingPrice: s.starting_price,
    change24h: round(price - ref),
    changePercent24h: round(((price - ref) / ref) * 100, 2),
    sharesInPool: round(s.share_reserve),
    shortInterest: round(s.short_interest ?? 0),
    maxTradeShares: Math.floor(s.share_reserve * config.maxTradeShare),
    auraInPool: round(s.aura_reserve, 2),
    // Total valuation: today's price times every share in existence (in the pool plus held by traders).
    totalShares: round(s.share_reserve + (s.held ?? 0) - (s.short_interest ?? 0)),
    marketCap: round(price * (s.share_reserve + (s.held ?? 0) - (s.short_interest ?? 0)), 2),
  };
}

function publicQuote(stock, q) {
  return {
    symbol: stock.symbol,
    side: q.side,
    shares: q.shares,
    aura: round(q.aura, 2),
    pricePerShare: round(q.pricePerShare),
    priceBefore: round(q.priceBefore),
    priceAfter: round(q.priceAfter),
    fee: config.tradeFee,
  };
}

const toIso = (sqliteTime) => sqliteTime.replace(' ', 'T') + 'Z';
