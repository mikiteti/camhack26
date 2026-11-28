import { Router } from 'express';
import { transaction } from '../db.js';
import { config } from '../config.js';
import { requireAuth } from '../auth.js';
import {
  quoteBuy, quoteSell, spotPrice, round, AmmError, poolAt, decayedPrice,
  DECAY_GRACE_MS, timeMs, sqlTimestamp,
} from '../amm.js';

const DAY = 86_400_000;
const RANGES = {
  '1h': DAY / 24,
  '24h': DAY,
  '7d': 7 * DAY,
  '30d': 30 * DAY,
};

export function stockRoutes(db) {
  const r = Router();
  const getStock = db.prepare('SELECT * FROM stocks_with_activity WHERE symbol = ?');
  const priceAtOrBefore = db.prepare(`
    SELECT price, recorded_at FROM price_history
    WHERE stock_id = ? AND recorded_at <= ?
    ORDER BY recorded_at DESC, id DESC LIMIT 1`);
  const historySince = db.prepare(`
    SELECT price, recorded_at FROM price_history
    WHERE stock_id = ? AND recorded_at > ? AND recorded_at <= ?
    ORDER BY recorded_at, id`);
  const stockAt = (stock, now) => {
    const cutoff = now - DAY;
    const anchor = priceAtOrBefore.get(stock.id, sqlTimestamp(cutoff));
    const reference = anchor
      ? decayedPrice(anchor.price, stock.starting_price, timeMs(anchor.recorded_at), cutoff)
      : stock.starting_price;
    return publicStock(poolAt(stock, now), reference);
  };

  const findStock = (req, res) => {
    const stock = getStock.get(String(req.params.symbol));
    if (!stock) res.status(404).json({ error: 'No stock with that symbol' });
    return stock;
  };

  // List every stock with its current price and 24h change.
  r.get('/', (_req, res) => {
    const stocks = db.prepare('SELECT * FROM stocks_with_activity ORDER BY symbol').all();
    const now = Date.now();
    res.json({ stocks: stocks.map((s) => stockAt(s, now)) });
  });

  r.get('/:symbol', (req, res) => {
    const stock = findStock(req, res);
    if (stock) res.json({ stock: stockAt(stock, Date.now()) });
  });

  // Price history for graphs. ?range=1h|24h|7d|30d|all (default 24h)
  r.get('/:symbol/history', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const range = String(req.query.range ?? '24h');
    if (range !== 'all' && !Object.hasOwn(RANGES, range)) {
      return res.status(400).json({ error: `range must be one of ${[...Object.keys(RANGES), 'all'].join(', ')}` });
    }
    const now = Date.now();
    const start = range === 'all' ? timeMs(stock.created_at) : now - RANGES[range];
    const cutoff = sqlTimestamp(range === 'all' ? start - 1 : start);
    const previous = range === 'all' ? null : priceAtOrBefore.get(stock.id, cutoff);
    const anchors = historySince.all(stock.id, cutoff, sqlTimestamp(now));
    if (previous) anchors.unshift(previous);
    if (!anchors.length) anchors.push({ price: spotPrice(stock), recorded_at: stock.activity_at });
    res.json({ symbol: stock.symbol, range, points: historyPoints(stock, anchors, start, now) });
  });

  // Preview a trade without doing it. ?side=buy|sell&shares=10
  r.get('/:symbol/quote', (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const side = req.query.side;
    const shares = parseShares(req.query.shares);
    if (side !== 'buy' && side !== 'sell') return res.status(400).json({ error: 'side must be buy or sell' });
    const pool = poolAt(stock, Date.now());
    const q = side === 'buy' ? quoteBuy(pool, shares, config.tradeFee) : quoteSell(pool, shares, config.tradeFee);
    res.json({ quote: publicQuote(stock, q) });
  });

  r.post('/:symbol/buy', requireAuth, (req, res) => {
    const stock = findStock(req, res);
    if (!stock) return;
    const shares = parseShares(req.body?.shares);

    const result = transaction(db, () => {
      const fresh = getStock.get(stock.symbol); // re-read inside the transaction
      const now = Date.now();
      const pool = poolAt(fresh, now);
      const q = quoteBuy(pool, shares, config.tradeFee);
      const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(req.user.id);
      if (q.aura > aura) throw new AmmError(`Not enough aura: this costs ${round(q.aura, 2)}, you have ${round(aura, 2)}`);

      db.prepare('UPDATE users SET aura = aura - ? WHERE id = ?').run(q.aura, req.user.id);
      db.prepare(`
        INSERT INTO holdings (user_id, stock_id, shares, cost_basis) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, stock_id) DO UPDATE SET
          shares = shares + excluded.shares,
          cost_basis = cost_basis + excluded.cost_basis,
          updated_at = datetime('now')`).run(req.user.id, fresh.id, shares, q.aura);
      return applyTrade(db, req.user.id, fresh, pool, q, now);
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
        .prepare('SELECT shares, cost_basis FROM holdings WHERE user_id = ? AND stock_id = ?')
        .get(req.user.id, fresh.id);
      const owned = holding?.shares ?? 0;
      if (shares > owned + 1e-9) throw new AmmError(`You only own ${round(owned)} shares of ${fresh.symbol}`);
      const now = Date.now();
      const pool = poolAt(fresh, now);
      const q = quoteSell(pool, shares, config.tradeFee);

      db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?').run(q.aura, req.user.id);
      const remaining = owned - shares;
      if (remaining <= 1e-9) {
        db.prepare('DELETE FROM holdings WHERE user_id = ? AND stock_id = ?').run(req.user.id, fresh.id);
      } else {
        // Reduce cost basis proportionally so average cost per share stays the same.
        db.prepare(`
          UPDATE holdings SET shares = ?, cost_basis = ?, updated_at = datetime('now')
          WHERE user_id = ? AND stock_id = ?`).run(
          remaining,
          holding.cost_basis * (remaining / owned),
          req.user.id,
          fresh.id,
        );
      }
      return applyTrade(db, req.user.id, fresh, pool, q, now);
    });
    res.json(result);
  });

  return r;
}

// Shared bookkeeping after a buy or sell: move the pool, log the trade, record the new price.
function applyTrade(db, userId, stock, pool, q, now) {
  const timestamp = sqlTimestamp(now);
  db.prepare('UPDATE stocks SET aura_reserve = ?, share_reserve = ? WHERE id = ?').run(
    q.newAuraReserve,
    q.newShareReserve,
    stock.id,
  );
  db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after,
      created_at, decay_aura, decay_shares)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    userId, stock.id, q.side, q.shares, q.aura, q.pricePerShare, q.priceAfter,
    timestamp.slice(0, 19), pool.aura_reserve - stock.aura_reserve, pool.share_reserve - stock.share_reserve,
  );
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)').run(
    stock.id, q.priceAfter, timestamp,
  );
  const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(userId);
  return { trade: publicQuote(stock, q), aura: round(aura, 2) };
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
    price: round(price),
    startingPrice: s.starting_price,
    change24h: round(price - ref),
    changePercent24h: round(((price - ref) / ref) * 100, 2),
    sharesInPool: round(s.share_reserve),
    auraInPool: round(s.aura_reserve, 2),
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

// Keep trade anchors and sample inactivity between them, including at the range boundary.
function historyPoints(stock, anchors, start, now) {
  const points = [];
  const interval = Math.max(60_000, Math.ceil((now - start) / 300));
  const add = (price, time) => points.push({ price: round(price), time: new Date(time).toISOString() });
  for (const [i, anchor] of anchors.entries()) {
    const at = timeMs(anchor.recorded_at);
    const next = anchors[i + 1];
    const end = next ? timeMs(next.recorded_at) - 1 : now;
    const priceAt = (t) => decayedPrice(anchor.price, stock.starting_price, at, t);
    const from = Math.max(start, at);
    if (at >= start) add(anchor.price, at);
    else if (from <= end) add(priceAt(from), from);
    const decayStart = Math.max(from, at + DECAY_GRACE_MS);
    if (end > decayStart && priceAt(end) < priceAt(decayStart)) {
      if (decayStart > from) add(priceAt(decayStart), decayStart);
      for (let t = decayStart + interval; t < end; t += interval) add(priceAt(t), t);
      add(priceAt(end), end);
    } else if (!next && from < now && at < start) {
      add(priceAt(now), now);
    }
  }
  return points;
}
