import { Router } from 'express';
import { transaction } from '../db.js';
import { config } from '../config.js';
import { requireAuth } from '../auth.js';
import { isRetired, retiredPlaceholders, retiredSymbols } from '../retiredStocks.js';
import { quoteBuy, quoteSell, sharesForAura, sharesForPayout, spotPrice, round, AmmError } from '../amm.js';
import { moderate as defaultModerate } from '../moderation.js';
import { decodeDataUrl, processIcon } from '../images.js';
import { checkCanList, checkIconUnique, checkUnique, createListing, ListingError, parseListing } from '../listing.js';
import { fileReport, REPORT_REASONS, reportStatus } from '../delist.js';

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
    (SELECT COALESCE(SUM(h.shares), 0) FROM holdings h WHERE h.stock_id = stocks.id) AS held`;
  const getStock = db.prepare(`SELECT ${COLS} FROM stocks WHERE symbol = ?`);
  const lastDelisting = db.prepare('SELECT reason, reports, holders, shares, aura_refunded, created_at FROM delistings WHERE stock_id = ? ORDER BY id DESC LIMIT 1');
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
          reports: d.reports,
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

  r.get('/:symbol/reports', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const mine = req.user
      ? db.prepare('SELECT reason FROM stock_reports WHERE stock_id = ? AND user_id = ?').get(stock.id, req.user.id)?.reason ?? null
      : null;
    const { reports, needed, byReason } = reportStatus(db, stock);
    res.json({ reasons: REPORT_REASONS, reports, needed, byReason, mine });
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
      reports: result.reports,
      needed: result.needed,
      byReason: result.byReason,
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

  r.post('/:symbol/buy', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    if (stock.status === 'delisted') return res.status(410).json({ error: DELISTED });
    if (isRetired(stock.symbol)) return res.status(403).json({ error: 'This listing is closed to new purchases.' });
    const result = transaction(db, () => {
      const fresh = getStock.get(stock.symbol); // re-read inside the transaction
      if (fresh.status === 'delisted') throw Object.assign(new AmmError(DELISTED), { status: 410 });
      // Buy either a number of shares, or as many shares as an aura amount pays for.
      const shares = req.body?.aura != null ? sharesFromAura(fresh, req.body.aura) : parseShares(req.body?.shares);
      checkTradeSize(fresh, shares);
      const q = quoteBuy(fresh, shares, config.tradeFee);
      const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
      if (q.aura > aura) throw new AmmError(`Not enough aura: this costs ${round(q.aura, 2)}, you have ${round(aura, 2)}`);

      db.prepare('UPDATE users SET aura = aura - ? WHERE id = ?').run(q.aura, req.user.id);
      db.prepare(`
        INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (user_id, stock_id) DO UPDATE SET
          shares = shares + excluded.shares,
          cost_basis = cost_basis + excluded.cost_basis,
          entry_basis = COALESCE(entry_basis, 0) + excluded.entry_basis,
          updated_at = datetime('now')`).run(req.user.id, fresh.id, shares, q.aura, shares * q.priceBefore);
      return applyTrade(db, req.user.id, fresh, q);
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
      const fresh = getStock.get(stock.symbol);
      const holding = db
        .prepare('SELECT shares, cost_basis, entry_basis FROM holdings WHERE user_id = ? AND stock_id = ?')
        .get(req.user.id, fresh.id);
      const owned = holding?.shares ?? 0;
      // Sell either a number of shares, or as few shares as pay out an aura amount.
      let shares = req.body?.aura != null ? sharesForAuraBack(fresh, req.body.aura) : parseShares(req.body?.shares);
      // Don't leave dust behind: if what would be left is worth under a hundredth of an aura, sell it all.
      const left = owned - shares;
      if (left > 0 && (left < 0.0001 || left * (fresh.aura_reserve / fresh.share_reserve) < 0.01)) shares = owned;
      if (shares > owned + 1e-9) {
        throw new AmmError(
          req.body?.aura != null
            ? `Your ${round(owned)} ${fresh.symbol} would pay out ${round(quoteSell(fresh, owned, config.tradeFee).aura, 2)} at most`
            : `You only own ${round(owned)} shares of ${fresh.symbol}`,
        );
      }
      checkTradeSize(fresh, shares);
      const q = quoteSell(fresh, shares, config.tradeFee);

      db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?').run(q.aura, req.user.id);
      const remaining = owned - shares;
      if (remaining <= 1e-9) {
        db.prepare('DELETE FROM holdings WHERE user_id = ? AND stock_id = ?').run(req.user.id, fresh.id);
      } else {
        // Reduce both bases proportionally so the average per share stays the same.
        db.prepare(`
          UPDATE holdings SET shares = ?, cost_basis = ?, entry_basis = ?, updated_at = datetime('now')
          WHERE user_id = ? AND stock_id = ?`).run(
          remaining,
          holding.cost_basis * (remaining / owned),
          (holding.entry_basis ?? 0) * (remaining / owned),
          req.user.id,
          fresh.id,
        );
      }
      return applyTrade(db, req.user.id, fresh, q);
    });
    res.json(result);
  });

  return r;
}

// Shared bookkeeping after a buy or sell: move the pool, log the trade, record the new price.
function applyTrade(db, userId, stock, q) {
  db.prepare('UPDATE stocks SET aura_reserve = ?, share_reserve = ? WHERE id = ?').run(
    q.newAuraReserve,
    q.newShareReserve,
    stock.id,
  );
  db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(userId, stock.id, q.side, q.shares, q.aura, q.pricePerShare, q.priceAfter);
  db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, ?)').run(stock.id, q.priceAfter);
  const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(userId);
  return { trade: publicQuote(stock, q), aura: round(aura, 2) };
}

function sharesFromAura(stock, raw) {
  const aura = Number(raw);
  if (!Number.isFinite(aura) || aura <= 0) throw new AmmError('aura must be a positive number');
  const shares = sharesForAura(stock, aura, config.tradeFee);
  if (!(shares > 0)) throw new AmmError('That is not enough aura for a single share');
  return shares;
}

function sharesForAuraBack(stock, raw) {
  const aura = Number(raw);
  if (!Number.isFinite(aura) || aura <= 0) throw new AmmError('aura must be a positive number');
  const shares = sharesForPayout(stock, aura, config.tradeFee);
  if (!Number.isFinite(shares)) throw new AmmError(`The ${stock.symbol} pool can't pay out that much`);
  return Math.max(shares, 0.0001);
}

// One trade can move at most a set share of a pool, so nobody can moon a stock in one click.
function checkTradeSize(stock, shares) {
  const max = Math.floor(stock.share_reserve * config.maxTradeShare * 10_000) / 10_000;
  if (shares > max) {
    const err = new AmmError(
      `One trade can move at most ${config.maxTradeShare * 100}% of the pool: ${round(max)} shares of ${stock.symbol}`,
    );
    err.maxShares = round(max);
    throw err;
  }
}

function parseShares(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new AmmError('shares must be a positive number');
  if (Math.round(n * 10000) !== n * 10000) throw new AmmError('shares can have at most 4 decimal places');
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
    maxTradeShares: Math.floor(s.share_reserve * config.maxTradeShare * 10_000) / 10_000,
    auraInPool: round(s.aura_reserve, 2),
    // Total valuation: today's price times every share in existence (in the pool plus held by traders).
    totalShares: round(s.share_reserve + (s.held ?? 0)),
    marketCap: round(price * (s.share_reserve + (s.held ?? 0)), 2),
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
