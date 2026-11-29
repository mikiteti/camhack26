// Constant-product AMM (like Uniswap v2), with aura on one side and shares on the other.
//   k = auraReserve * shareReserve      price = auraReserve / shareReserve
// Buying shares removes them from the pool and adds aura, so the price goes up.
// Selling does the opposite. Bigger trades get worse average prices (slippage).

export const spotPrice = (stock) => stock.aura_reserve / stock.share_reserve;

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

// What selling `shares` right now would actually pay out, after the fee and slippage.
// Holdings are valued at this (not spot price x shares), so pumping a thin pool you own
// most of doesn't show up as a paper gain you could never cash out.
// Fewest shares that pay out at least `aura` after the fee, rounded up to 4 decimal places.
// Infinity if the pool can't pay that much at all.
export function sharesForPayout(stock, aura, fee = 0) {
  const gross = aura / (1 - fee);
  if (gross >= stock.aura_reserve) return Infinity;
  const k = stock.aura_reserve * stock.share_reserve;
  const shares = k / (stock.aura_reserve - gross) - stock.share_reserve;
  return Math.max(1, Math.round(shares)); // shares trade whole: the nearest whole number of shares
}

// How many shares `aura` buys (fee included), exactly, before rounding to whole shares.
export function exactSharesForAura(stock, aura, fee = 0) {
  const k = stock.aura_reserve * stock.share_reserve;
  return stock.share_reserve - k / (stock.aura_reserve + aura / (1 + fee));
}

// Shares trade whole: `aura` buys the nearest whole number of shares (so it may cost a little
// more or less than `aura`). Pass `{ floor: true }` to never go over `aura`.
export function sharesForAura(stock, aura, fee = 0, { floor = false } = {}) {
  const exact = exactSharesForAura(stock, aura, fee);
  return floor ? Math.floor(exact + 1e-9) : Math.round(exact);
}

export function liquidationValue(stock, shares, fee = 0) {
  return shares > 0 ? quoteSell(stock, shares, fee).aura : 0;
}

export class AmmError extends Error {
  status = 400;
}
