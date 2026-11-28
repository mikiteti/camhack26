import { Router } from 'express';
import { transaction } from '../db.js';
import { config } from '../config.js';
import { requireAuth } from '../auth.js';
import { isRetired, retiredPlaceholders, retiredSymbols } from '../retiredStocks.js';
import { quoteBuy, quoteSell, sharesForAura, spotPrice, round, AmmError } from '../amm.js';

const RANGES = {
  '1h': '-1 hours',
  '24h': '-1 days',
  '7d': '-7 days',
  '30d': '-30 days',
};

export function stockRoutes(db) {
  const r = Router();
  // `held`: shares owned by traders. Together with the pool's shares, that's every share in existence.
  const HELD = '(SELECT COALESCE(SUM(h.shares), 0) FROM holdings h WHERE h.stock_id = stocks.id) AS held';
  const getStock = db.prepare(`SELECT *, ${HELD} FROM stocks WHERE symbol = ?`);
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
    SELECT *, ${HELD} FROM stocks WHERE symbol NOT IN (${retiredPlaceholders}) ORDER BY symbol`);
  let listCache = null;
  r.get('/', (_req, res) => {
    const key = lastPricePoint.get().id;
    if (!listCache || listCache.key !== key || Date.now() - listCache.at > 5000) {
      const stocks = activeStocks.all(...retiredSymbols);
      listCache = { key, at: Date.now(), body: JSON.stringify({ stocks: stocks.map((s) => publicStock(s, price24hAgo(s.id))) }) };
    }
    res.type('json').send(listCache.body);
  });

  r.get('/:symbol', (req, res) => {
    const stock = findStock(req, res);
    if (stock) res.json({ stock: publicStock(stock, price24hAgo(stock.id)) });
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
    if (side === 'buy' && isRetired(stock.symbol)) return res.status(403).json({ error: 'This listing is closed to new purchases.' });
    const shares =
      side === 'buy' && req.query.aura != null ? sharesFromAura(stock, req.query.aura) : parseShares(req.query.shares);
    checkTradeSize(stock, shares);
    const q = side === 'buy' ? quoteBuy(stock, shares, config.tradeFee) : quoteSell(stock, shares, config.tradeFee);
    res.json({ quote: publicQuote(stock, q) });
  });

  r.post('/:symbol/buy', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    if (isRetired(stock.symbol)) return res.status(403).json({ error: 'This listing is closed to new purchases.' });
    const result = transaction(db, () => {
      const fresh = getStock.get(stock.symbol); // re-read inside the transaction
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
    const shares = parseShares(req.body?.shares);

    const result = transaction(db, () => {
      const fresh = getStock.get(stock.symbol);
      const holding = db
        .prepare('SELECT shares, cost_basis, entry_basis FROM holdings WHERE user_id = ? AND stock_id = ?')
        .get(req.user.id, fresh.id);
      const owned = holding?.shares ?? 0;
      if (shares > owned + 1e-9) throw new AmmError(`You only own ${round(owned)} shares of ${fresh.symbol}`);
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
    delisted: isRetired(s.symbol),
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
