// Reports and auto-delisting.
//
// The rule (also in docs/API.md "Reports and delisting"):
//   A report counts when it comes from a real player (not a bot, not the meme's creator) who has
//   made at least one trade on the exchange. Fresh throwaway accounts can't brigade for free.
//   The bar scales with how many players there are for each meme on the market:
//     daily players  = real players who traded anything in the last 24 hours
//     listed memes   = stocks open for trading (not retired, not removed)
//     reports needed = max(DELIST_MIN_REPORTS, ceil(DELIST_REPORT_FACTOR x daily players / listed memes))
//   With the defaults (5 and 3): 300 daily players and 100 memes need 9 reports; a quiet day still
//   needs 5, so one or two people can never take a meme down. The bar is the same for every meme
//   at a given moment. Neither the count nor the bar is shown to players.
//
// Removal pays every holder (bots included) in aura and closes the pool:
//   The pool has A aura and S shares, and holders own H shares between them. If every holder sold
//   at once, the AMM would pay out A x H / (S + H) in total (before fees), whatever the order.
//   Each holder gets their pro-rata slice of that: shares x A / (S + H), with no fee taken. It's
//   logged as a sell at that price, so balances, trade history, charts and the leaderboard agree,
//   and the pool keeps k = A x S, exactly as if the sells had happened.
import { config } from './config.js';
import { round } from './amm.js';
import { retiredPlaceholders, retiredSymbols } from './retiredStocks.js';
import { maintainShortsForStock } from './shorts.js';

export const REPORT_REASONS = {
  indecent: 'Indecent',
  duplicate: 'Duplicate',
  mean: 'Mean or hateful',
  not_meme: 'Not a meme',
};

export function reportsNeeded(db) {
  const { players } = db
    .prepare(`
      SELECT COUNT(DISTINCT t.user_id) AS players FROM trades t JOIN users u ON u.id = t.user_id
      WHERE u.is_bot = 0 AND t.created_at > datetime('now', '-1 days')`)
    .get();
  const { memes } = db
    .prepare(`SELECT COUNT(*) AS memes FROM stocks WHERE status = 'active' AND symbol NOT IN (${retiredPlaceholders})`)
    .get(...retiredSymbols);
  return Math.max(config.delistMinReports, Math.ceil((config.delistReportFactor * players) / Math.max(1, memes)));
}

export function reportStatus(db, stock) {
  const { counted } = db
    .prepare(`
      SELECT COUNT(*) AS counted FROM stock_reports r JOIN users u ON u.id = r.user_id
      WHERE r.stock_id = ? AND u.is_bot = 0 AND u.id IS NOT ?
        AND EXISTS (SELECT 1 FROM trades t WHERE t.user_id = u.id)`)
    .get(stock.id, stock.creator_id);
  const needed = reportsNeeded(db);
  const byReason = Object.fromEntries(Object.keys(REPORT_REASONS).map((r) => [r, 0]));
  for (const row of db.prepare('SELECT reason, COUNT(*) AS n FROM stock_reports WHERE stock_id = ? GROUP BY reason').all(stock.id)) {
    byReason[row.reason] = row.n;
  }
  return { reports: counted, needed, byReason };
}

// Removes the stock and refunds every holder. Call inside a transaction.
export function delistStock(db, stock, { reason, reports, needed }) {
  maintainShortsForStock(db, stock.id, Date.now(), { delisting: true });
  const pool = db.prepare('SELECT aura_reserve, share_reserve FROM stocks WHERE id = ?').get(stock.id);
  const A = pool.aura_reserve;
  const S = pool.share_reserve;
  const holders = db.prepare('SELECT user_id, shares FROM holdings WHERE stock_id = ? AND shares > 0').all(stock.id);
  const H = holders.reduce((sum, h) => sum + h.shares, 0);
  const perShare = A / (S + H);
  const finalAura = A - perShare * H; // = A x S / (S + H)
  const finalShares = S + H;
  const priceAfter = finalAura / finalShares;

  const pay = db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?');
  const logSell = db.prepare(`
    INSERT INTO trades (user_id, stock_id, side, shares, aura_amount, price_per_share, price_after)
    VALUES (?, ?, 'sell', ?, ?, ?, ?)`);
  let refunded = 0;
  for (const h of holders) {
    const amount = h.shares * perShare;
    refunded += amount;
    pay.run(amount, h.user_id);
    logSell.run(h.user_id, stock.id, h.shares, amount, perShare, priceAfter);
  }
  db.prepare('DELETE FROM holdings WHERE stock_id = ?').run(stock.id);
  db.prepare(`UPDATE stocks SET status = 'delisted', delisted_at = datetime('now'), aura_reserve = ?, share_reserve = ? WHERE id = ?`).run(
    finalAura, finalShares, stock.id,
  );
  db.prepare('INSERT INTO price_history (stock_id, price) VALUES (?, ?)').run(stock.id, priceAfter);
  db.prepare(`
    INSERT INTO delistings (stock_id, reason, reports, needed, holders, shares, aura_refunded)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(stock.id, reason, reports, needed, holders.length, H, refunded);
  console.log(`Delisted ${stock.symbol} (${reason}): refunded Â${round(refunded, 2)} to ${holders.length} holders`);
  return { holders: holders.length, shares: round(H), auraRefunded: round(refunded, 2), pricePerShare: round(perShare) };
}

// Records (or changes) a player's report, then delists the stock if the rule is now met.
// Call inside a transaction. Returns the new report status, plus `delisting` if it was removed.
export function fileReport(db, stock, userId, reason) {
  db.prepare(`
    INSERT INTO stock_reports (stock_id, user_id, reason) VALUES (?, ?, ?)
    ON CONFLICT (stock_id, user_id) DO UPDATE SET reason = excluded.reason`).run(stock.id, userId, reason);
  const status = reportStatus(db, stock);
  if (status.reports < status.needed) return { ...status, delisted: false };
  const top = Object.entries(status.byReason).sort((a, b) => b[1] - a[1])[0][0];
  const delisting = delistStock(db, stock, { reason: top, reports: status.reports, needed: status.needed });
  return { ...status, delisted: true, delisting };
}
