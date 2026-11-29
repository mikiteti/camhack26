// The bookkeeping behind one buy or sell, shared by the API (routes/stocks.js) and the live
// bots (livebots.js), so a bot trade is exactly the same thing as a player's trade.
// Call these inside a transaction, with a stock row read inside that same transaction.
import { config } from './config.js';
import { quoteBuy, quoteSell, round, AmmError } from './amm.js';
import { liquidateShorts, moveMarket } from './shorts.js';

// Same format as SQLite's datetime('now'). Times come from Date.now(), so a backfill can run
// the bots on a simulated clock (see backfillLiveBots in livebots.js).
const sqlTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

// One trade can move at most a set share of a pool, so nobody can moon a stock in one click.
export function maxTradeShares(stock) {
  return Math.floor(stock.share_reserve * config.maxTradeShare); // shares trade whole
}

export function checkTradeSize(stock, shares) {
  const max = maxTradeShares(stock);
  if (shares > max) {
    const err = new AmmError(
      `One trade can move at most ${config.maxTradeShare * 100}% of the pool: ${round(max)} shares of ${stock.symbol}`,
    );
    err.maxShares = round(max);
    throw err;
  }
}

// Buys `shares` of `stock` for the user. Returns the quote and the user's aura afterwards.
export function buyShares(db, userId, stock, shares) {
  checkTradeSize(stock, shares);
  const q = quoteBuy(stock, shares, config.tradeFee);
  const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(userId);
  if (q.aura > aura) throw new AmmError(`Not enough aura: this costs ${round(q.aura, 2)}, you have ${round(aura, 2)}`);

  db.prepare('UPDATE users SET aura = aura - ? WHERE id = ?').run(q.aura, userId);
  db.prepare(`
    INSERT INTO holdings (user_id, stock_id, shares, cost_basis, entry_basis, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, stock_id) DO UPDATE SET
      shares = shares + excluded.shares,
      cost_basis = cost_basis + excluded.cost_basis,
      entry_basis = COALESCE(entry_basis, 0) + excluded.entry_basis,
      updated_at = excluded.updated_at`).run(userId, stock.id, shares, q.aura, shares * q.priceBefore, sqlTime(Date.now()));
  return applyTrade(db, userId, stock, q);
}

// Sells `shares` of `stock` for the user. `byAura` only changes the wording of the
// "you don't own that many" error. Returns the quote and the user's aura afterwards.
export function sellShares(db, userId, stock, shares, { byAura = false } = {}) {
  const holding = db
    .prepare('SELECT shares, cost_basis, entry_basis FROM holdings WHERE user_id = ? AND stock_id = ?')
    .get(userId, stock.id);
  const owned = holding?.shares ?? 0;
  // Don't leave dust behind: less than a whole share (only older holdings can have fractions)
  // or something worth under a hundredth of an aura is sold with the rest.
  const left = owned - shares;
  if (left > 0 && (left < 1 || left * (stock.aura_reserve / stock.share_reserve) < 0.01)) shares = owned;
  if (shares > owned + 1e-9) {
    throw new AmmError(
      byAura
        ? `Your ${round(owned)} ${stock.symbol} would pay out ${round(quoteSell(stock, owned, config.tradeFee).aura, 2)} at most`
        : `You only own ${round(owned)} shares of ${stock.symbol}`,
    );
  }
  checkTradeSize(stock, shares);
  const q = quoteSell(stock, shares, config.tradeFee);

  db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?').run(q.aura, userId);
  const remaining = owned - shares;
  if (remaining <= 1e-9) {
    db.prepare('DELETE FROM holdings WHERE user_id = ? AND stock_id = ?').run(userId, stock.id);
  } else {
    // Reduce both bases proportionally so the average per share stays the same.
    db.prepare(`
      UPDATE holdings SET shares = ?, cost_basis = ?, entry_basis = ?, updated_at = ?
      WHERE user_id = ? AND stock_id = ?`).run(
      remaining,
      holding.cost_basis * (remaining / owned),
      (holding.entry_basis ?? 0) * (remaining / owned),
      sqlTime(Date.now()),
      userId,
      stock.id,
    );
  }
  return applyTrade(db, userId, stock, q);
}

// Move the pool, log the trade, record the new price.
function applyTrade(db, userId, stock, q) {
  const now = Date.now();
  moveMarket(db, stock.id, q, now);
  db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, stock.id, q.side, q.shares, q.aura, q.pricePerShare, q.priceAfter, sqlTime(now));
  liquidateShorts(db, stock.id, now);
  const { aura } = db.prepare('SELECT aura FROM users WHERE id = ?').get(userId);
  return { q, aura };
}
