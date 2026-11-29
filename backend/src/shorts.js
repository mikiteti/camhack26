import { AmmError, quoteBuy, quoteSell, round, spotPrice } from './amm.js';
import { config } from './config.js';
import { transaction } from './db.js';
import { isRetired, retiredPlaceholders, retiredSymbols } from './retiredStocks.js';

const openForStock = (db, id) => db.prepare(
  "SELECT * FROM short_positions WHERE stock_id = ? AND status = 'OPEN' ORDER BY id",
).all(id);
const poolOf = (db, id) => db.prepare(
  'SELECT id, symbol, status, aura_reserve, share_reserve FROM stocks WHERE id = ?',
).get(id);
const after = (q) => ({ aura_reserve: q.newAuraReserve, share_reserve: q.newShareReserve });
const total = (rows, field) => rows.reduce((sum, row) => sum + row[field], 0);
const buyback = (pool, shares) => quoteBuy(pool, shares, config.tradeFee);
const unavailable = (stock) => stock.status === 'delisted' || isRetired(stock.symbol);

export function moveMarket(db, stockId, quote, now = Date.now()) {
  db.prepare('UPDATE stocks SET aura_reserve = ?, share_reserve = ? WHERE id = ?')
    .run(quote.newAuraReserve, quote.newShareReserve, stockId);
  const timestamp = new Date(now).toISOString().slice(0, 23).replace('T', ' ');
  db.prepare('INSERT INTO price_history (stock_id, price, recorded_at) VALUES (?, ?, ?)').run(stockId, quote.priceAfter, timestamp);
}

export function shortEquity(pool, position) {
  if (position.shares >= pool.share_reserve) return 0;
  return Math.max(0, position.collateral + position.escrow - buyback(pool, position.shares).aura);
}

function liquidationPrice(pool, position) {
  // Hold the share reserve fixed and solve for the spot price at which the AMM
  // buyback costs escrow plus the allowed loss. Share liquidity changes with trades.
  const target = position.escrow + position.collateral * config.shortLossRatio;
  return target * (1 - position.shares / pool.share_reserve) / (position.shares * (1 + config.tradeFee));
}

function reserveAvailable(db, excludeStock = 0) {
  const { aura, committed, gaps } = db.prepare(`
    SELECT aura, (SELECT COALESCE(SUM(escrow), 0) FROM short_positions WHERE status = 'OPEN') AS committed
    , (SELECT COALESCE(SUM(gap_budget), 0) FROM short_market_risk WHERE stock_id != ?) AS gaps
    FROM short_reserve WHERE id = 1`).get(excludeStock);
  return aura - committed - gaps;
}

function checkOpen(db, stock, userId, shares) {
  if (!stock || unavailable(stock)) throw new AmmError('This listing is closed to new shorts.');
  if (shares > stock.share_reserve * config.maxTradeShare) throw new AmmError('Too many shares for one short.');
  const gross = quoteSell(stock, shares);
  const execution = quoteSell(stock, shares, config.tradeFee);
  const position = { shares, collateral: gross.aura * config.shortCollateralRatio, escrow: execution.aura };
  if (!(position.collateral > 0 && position.escrow > 0)) throw new AmmError('Short amount is too small.');
  const existing = openForStock(db, stock.id);
  const userExposure = db.prepare(`
    SELECT COALESCE(SUM(collateral), 0) AS aura FROM short_positions WHERE user_id = ? AND status = 'OPEN'`).get(userId).aura;
  if (position.collateral > config.shortMaxPositionAura) throw new AmmError('Short exceeds the position limit.');
  if (position.collateral + userExposure > config.shortMaxUserAura) throw new AmmError('Short exceeds your exposure limit.');
  if (existing.length >= config.shortMaxMemePositions ||
      position.collateral + total(existing, 'collateral') > config.shortMaxMemeAura ||
      shares + total(existing, 'shares') > stock.share_reserve * config.shortMaxMemeShare) {
    throw new AmmError('This meme has reached its short interest limit.');
  }
  if (reserveAvailable(db) < position.escrow) throw new AmmError('The short reserve has insufficient funds.');
  if (db.prepare('SELECT aura FROM users WHERE id = ?').get(userId).aura < position.collateral) {
    throw new AmmError('Not enough aura to lock the required collateral.');
  }
  if (shouldLiquidate(after(execution), position)) throw new AmmError('This short would be liquidated immediately.');
  return { execution, gross, position };
}

export function previewShort(db, stock, userId, shares) {
  const { execution, gross, position } = checkOpen(db, stock, userId, shares);
  return {
    side: 'short', shares, aura: position.collateral, pricePerShare: gross.pricePerShare,
    priceBefore: execution.priceBefore, priceAfter: execution.priceAfter,
    liquidationPrice: liquidationPrice(after(execution), position),
    fee: config.tradeFee, durationHours: config.shortDurationHours,
  };
}

export function openShort(db, stockId, userId, shares, { minEntryPrice, maxCollateral }, now) {
  return transaction(db, () => {
    now ??= Date.now();
    maintainShortsForStock(db, stockId, now);
    const stock = poolOf(db, stockId);
    const { execution, gross, position } = checkOpen(db, stock, userId, shares);
    if (gross.pricePerShare < minEntryPrice || position.collateral > maxCollateral) {
      throw new AmmError('The price or required collateral changed. Review the new quote.');
    }
    const expiresAt = now + Math.round(config.shortDurationHours * 3_600_000);
    const { lastInsertRowid: id } = db.prepare(`
      INSERT INTO short_positions (user_id, stock_id, shares, entry_price, collateral, escrow, opened_at, expires_at, warned_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, stockId, shares, gross.pricePerShare, position.collateral,
        position.escrow, now, expiresAt, expiresAt - now <= 3_600_000 ? now : null);
    db.prepare('UPDATE users SET aura = aura - ? WHERE id = ?').run(position.collateral, userId);
    logTrade(db, id, 'OPEN', execution, gross.pricePerShare, gross.aura - execution.aura, -position.collateral, 0, 0, now);
    moveMarket(db, stockId, execution, now);
    liquidateShorts(db, stockId, now);
    return { id, aura: balance(db, userId) };
  });
}

function balance(db, userId) {
  return round(db.prepare('SELECT aura FROM users WHERE id = ?').get(userId).aura, 2);
}

function logTrade(db, id, kind, q, price, fee, delta, pnl, reserveLoss, now) {
  db.prepare(`INSERT INTO short_trades
    (position_id, kind, shares, price_per_share, price_after, fee, aura_delta, pnl, reserve_loss, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, kind, q.shares, price, q.priceAfter, fee, delta, pnl, reserveLoss, now);
}

function settle(db, stock, p, shares, kind, now) {
  const remaining = round(p.shares - shares);
  const remainingRatio = remaining / p.shares;
  const remainingCollateral = p.collateral * remainingRatio;
  const remainingEscrow = p.escrow * remainingRatio;
  const collateral = p.collateral - remainingCollateral;
  const escrow = p.escrow - remainingEscrow;
  const q = buyback(stock, shares);
  const pnl = escrow - q.aura;
  const payout = Math.max(0, collateral + pnl);
  // Opening proceeds funded escrow. Escrow and collateral pay the AMM for the
  // buyback; any deficit is a real transfer from the insurance reserve.
  const deficit = Math.max(0, -collateral - pnl);
  const updated = db.prepare(`
    UPDATE short_positions SET shares = ?, collateral = ?, escrow = ?, status = ?, reason = ?, closed_at = ?,
      revision = revision + 1 WHERE id = ? AND status = 'OPEN' AND revision = ?`)
    .run(remaining, remainingCollateral, remainingEscrow,
      remaining ? 'OPEN' : kind === 'CLOSE' || kind === 'DELISTED' ? 'CLOSED' : kind,
      remaining ? null : kind, remaining ? null : now, p.id, p.revision);
  if (updated.changes !== 1) throw new AmmError('This short position has changed.');
  if (!remaining) {
    db.prepare(`DELETE FROM short_market_risk WHERE stock_id = ? AND NOT EXISTS
      (SELECT 1 FROM short_positions WHERE stock_id = ? AND status = 'OPEN')`).run(p.stock_id, p.stock_id);
  }
  if (deficit > 0) {
    if (deficit > reserveAvailable(db, p.stock_id)) throw new AmmError('The short reserve cannot cover this market move.');
    db.prepare('UPDATE short_reserve SET aura = aura - ? WHERE id = 1').run(deficit);
  }
  db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?').run(payout, p.user_id);
  const gross = quoteBuy(stock, shares);
  logTrade(db, p.id, kind, q, gross.pricePerShare, q.aura - gross.aura, payout, payout - collateral, deficit, now);
  moveMarket(db, p.stock_id, q, now);
  return { payout, pnl: payout - collateral };
}

export function closeShort(db, id, userId, shares, revision, now) {
  return transaction(db, () => {
    now ??= Date.now();
    const get = db.prepare('SELECT * FROM short_positions WHERE id = ? AND user_id = ?');
    let p = get.get(id, userId);
    if (!p || p.status !== 'OPEN' || p.revision !== revision) throw new AmmError('This short position has changed or already closed.');
    if (p.expires_at <= now || unavailable(poolOf(db, p.stock_id))) throw new AmmError('This position is awaiting automatic settlement.');
    maintainShortsForStock(db, p.stock_id, now);
    p = get.get(id, userId);
    if (p.status !== 'OPEN') return { aura: balance(db, userId), status: p.status };
    if (shares > p.shares) throw new AmmError('Cannot close more shares than this position holds.');
    const result = settle(db, poolOf(db, p.stock_id), p, shares, 'CLOSE', now);
    liquidateShorts(db, p.stock_id, now);
    return { ...result, aura: balance(db, userId) };
  });
}

function shouldLiquidate(stock, p) {
  return p.shares >= stock.share_reserve || buyback(stock, p.shares).aura - p.escrow >= p.collateral * config.shortLossRatio;
}

function checkSettlementCapacity(db, pool, open) {
  if (!open.length) return;
  const shares = total(open, 'shares');
  const floor = pool.share_reserve - shares;
  // Worst case: every position closes in the most expensive part of the curve.
  // Each buy multiplies k by 1 + fee * quantity / pre-trade shares.
  const upperK = pool.aura_reserve * pool.share_reserve * Math.exp(config.tradeFee * shares / floor);
  const costPerShare = upperK * (1 + config.tradeFee) / floor ** 2;
  const gapBudget = open.reduce((sum, p) => sum + Math.max(0, costPerShare * p.shares - p.collateral - p.escrow), 0);
  if (gapBudget > reserveAvailable(db, pool.id)) throw new AmmError('The short reserve cannot guarantee settlement after this trade.');
  db.prepare(`INSERT INTO short_market_risk VALUES (?, ?) ON CONFLICT(stock_id) DO UPDATE SET gap_budget = excluded.gap_budget`)
    .run(pool.id, gapBudget);
}

// Process one position at a time in ID order and reprice after each buyback.
// Each iteration removes one row from the bounded set of positions open at entry.
export function liquidateShorts(db, stockId, now) {
  const open = openForStock(db, stockId);
  if (!open.length) return;
  const stock = poolOf(db, stockId);
  if (total(open, 'shares') >= stock.share_reserve) throw new AmmError('The pool must retain enough shares to settle open shorts.');
  let pool = stock;
  for (let remaining = open.length; remaining > 0; remaining--) {
    const index = open.findIndex((p) => shouldLiquidate(pool, p));
    if (index < 0) break;
    const [p] = open.splice(index, 1);
    settle(db, pool, p, p.shares, p.expires_at <= now ? 'EXPIRED' : 'LIQUIDATED', now);
    pool = poolOf(db, stockId);
  }
  checkSettlementCapacity(db, pool, open);
}

export function maintainShortsForStock(db, stockId, now, { delisting = false } = {}) {
  const stock = poolOf(db, stockId);
  if (!stock) return;
  const delisted = delisting || unavailable(stock);
  const due = db.prepare(`SELECT id FROM short_positions WHERE stock_id = ? AND status = 'OPEN'
    AND (expires_at <= ? OR ?) ORDER BY expires_at, id`).all(stockId, now, Number(delisted));
  for (const { id } of due) {
    const p = db.prepare("SELECT * FROM short_positions WHERE id = ? AND status = 'OPEN'").get(id);
    if (!p) continue;
    settle(db, poolOf(db, stockId), p, p.shares, delisted ? 'DELISTED' : 'EXPIRED', now);
    if (!delisted) liquidateShorts(db, stockId, now);
  }
}

export function runShortMaintenance(db, now = Date.now(), onError = (err) => { throw err; }) {
  const markets = db.prepare(`
    SELECT DISTINCT p.stock_id FROM short_positions p JOIN stocks s ON s.id = p.stock_id
    WHERE p.status = 'OPEN' AND (p.expires_at <= ? OR s.status = 'delisted' OR s.symbol IN (${retiredPlaceholders}))
    ORDER BY p.stock_id`)
    .all(now, ...retiredSymbols);
  for (const { stock_id } of markets) {
    try {
      transaction(db, () => maintainShortsForStock(db, stock_id, now));
    } catch (err) {
      onError(err);
    }
  }
  db.prepare(`UPDATE short_positions SET warned_at = ?
    WHERE status = 'OPEN' AND warned_at IS NULL AND expires_at > ? AND expires_at <= ?`)
    .run(now, now, now + 3_600_000);
}

export function startShortMaintenance(db, report = console.error) {
  runShortMaintenance(db);
  const tick = () => {
    try {
      runShortMaintenance(db, Date.now(), report);
    } catch (err) {
      report(err);
    }
  };
  const timer = setInterval(tick, config.shortExpiryInterval * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

export function shortPositionsOf(db, userId) {
  return db.prepare(`SELECT p.*, s.symbol, s.aura_reserve, s.share_reserve,
      (SELECT SUM(pnl) FROM short_trades WHERE position_id = p.id) AS realised
    FROM short_positions p JOIN stocks s ON s.id = p.stock_id
    WHERE p.user_id = ? AND (p.status = 'OPEN' OR p.id IN (
      SELECT id FROM short_positions WHERE user_id = ? AND status != 'OPEN' ORDER BY id DESC LIMIT 20
    )) ORDER BY p.status = 'OPEN' DESC, p.id DESC`).all(userId, userId).map((p) => {
    const equity = p.status === 'OPEN' ? shortEquity(p, p) : 0;
    const pnl = equity - p.collateral;
    return {
      id: p.id, symbol: p.symbol, shares: p.shares, status: p.status, revision: p.revision, reason: p.reason,
      entryPrice: p.entry_price, collateral: p.collateral, currentPrice: spotPrice(p),
      liquidationPrice: p.shares ? liquidationPrice(p, p) : null,
      expiresAt: new Date(p.expires_at).toISOString(), openedAt: new Date(p.opened_at).toISOString(),
      closedAt: p.closed_at == null ? null : new Date(p.closed_at).toISOString(),
      equity, pnl, pnlPct: p.collateral ? 100 * pnl / p.collateral : 0, realised: p.realised,
      expiryWarning: p.status === 'OPEN' && p.warned_at != null && !p.warning_read,
    };
  });
}

export function shortValueOf(db, userId) {
  return db.prepare(`SELECT p.shares, p.collateral, p.escrow, s.aura_reserve, s.share_reserve
    FROM short_positions p JOIN stocks s ON s.id = p.stock_id
    WHERE p.user_id = ? AND p.status = 'OPEN'`).all(userId)
    .reduce((value, p) => value + shortEquity(p, p), 0);
}

// A position is always a single entry lot. Replaying its events preserves the
// original per-share collateral and escrow through any number of partial closes.
export function shortEvents(db, since, userId = null) {
  const owner = userId == null ? '' : 'AND p.user_id = ?';
  return db.prepare(`
    SELECT t.*, p.user_id, p.stock_id, initial.shares AS initial_shares,
      -initial.aura_delta AS initial_collateral,
      -initial.aura_delta - initial.fee AS initial_escrow
    FROM short_positions p JOIN short_trades t ON t.position_id = p.id
    JOIN short_trades initial ON initial.position_id = p.id AND initial.kind = 'OPEN'
    WHERE (p.closed_at IS NULL OR p.closed_at >= ?) ${owner}
    ORDER BY t.created_at, t.id`).all(since, ...(userId == null ? [] : [userId]));
}

export function replayShortEvent(positions, event) {
  if (event.kind === 'OPEN') {
    positions.set(event.position_id, {
      user_id: event.user_id, stock_id: event.stock_id, shares: event.shares,
      collateral: event.initial_collateral, escrow: event.initial_escrow,
    });
    return;
  }
  const p = positions.get(event.position_id);
  const shares = round(p.shares - event.shares);
  if (!shares) positions.delete(event.position_id);
  else positions.set(event.position_id, {
    ...p, shares, collateral: event.initial_collateral * shares / event.initial_shares,
    escrow: event.initial_escrow * shares / event.initial_shares,
  });
}
