// Constant-product AMM (like Uniswap v2), with aura on one side and shares on the other.
//   k = auraReserve * shareReserve      price = auraReserve / shareReserve
// Buying shares removes them from the pool and adds aura, so the price goes up.
// Selling does the opposite. Bigger trades get worse average prices (slippage).

import { config } from './config.js';

export const spotPrice = (stock) => stock.aura_reserve / stock.share_reserve;
export const DECAY_GRACE_MS = 5 * 60_000;
export const DECAY_HALF_LIFE_MS = 5 * 86_400_000;

export function decayedPrice(price, listingPrice, activityTime, now) {
  const elapsed = now - activityTime - DECAY_GRACE_MS;
  const floor = listingPrice * 0.01;
  if (elapsed <= 0 || price <= floor) return price;
  return Math.max(floor, price * 2 ** (-(elapsed / DECAY_HALF_LIFE_MS) * config.decayAcceleration));
}

export const timeMs = (sqliteTime) => Date.parse(sqliteTime.replace(' ', 'T') + 'Z');
export const sqlTimestamp = (ms) => new Date(ms).toISOString().slice(0, -1).replace('T', ' ');

export function poolAt(stock, now, activityTime = timeMs(stock.activity_at)) {
  const price = spotPrice(stock);
  const current = decayedPrice(price, stock.starting_price, activityTime, now);
  if (current === price) return stock;
  // Move along the same constant-product curve before quoting the swap.
  const scale = Math.sqrt(current / price);
  return {
    ...stock,
    aura_reserve: stock.aura_reserve * scale,
    share_reserve: stock.share_reserve / scale,
  };
}

export const round = (n, dp = 4) => Math.round(n * 10 ** dp) / 10 ** dp;

export function quoteBuy(stock, shares, fee = 0) {
  if (!(shares > 0)) throw new AmmError('Share amount must be positive');
  if (shares >= stock.share_reserve) throw new AmmError('Not enough shares in the pool');
  const k = stock.aura_reserve * stock.share_reserve;
  const newShareReserve = stock.share_reserve - shares;
  const auraIntoPool = k / newShareReserve - stock.aura_reserve;
  const cost = auraIntoPool * (1 + fee); // fee is added on top and kept in the pool
  const newAuraReserve = stock.aura_reserve + cost;
  return {
    side: 'buy',
    shares,
    aura: cost,
    pricePerShare: cost / shares,
    priceBefore: spotPrice(stock),
    priceAfter: newAuraReserve / newShareReserve,
    newAuraReserve,
    newShareReserve,
  };
}

export function quoteSell(stock, shares, fee = 0) {
  if (!(shares > 0)) throw new AmmError('Share amount must be positive');
  const k = stock.aura_reserve * stock.share_reserve;
  const newShareReserve = stock.share_reserve + shares;
  const auraOutOfPool = stock.aura_reserve - k / newShareReserve;
  const payout = auraOutOfPool * (1 - fee); // fee is held back and kept in the pool
  const newAuraReserve = stock.aura_reserve - payout;
  return {
    side: 'sell',
    shares,
    aura: payout,
    pricePerShare: payout / shares,
    priceBefore: spotPrice(stock),
    priceAfter: newAuraReserve / newShareReserve,
    newAuraReserve,
    newShareReserve,
  };
}

export class AmmError extends Error {
  status = 400;
}
