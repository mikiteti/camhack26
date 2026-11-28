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
// Most shares `aura` can buy (fee included), rounded down to 4 decimal places.
export function sharesForAura(stock, aura, fee = 0) {
  const k = stock.aura_reserve * stock.share_reserve;
  const shares = stock.share_reserve - k / (stock.aura_reserve + aura / (1 + fee));
  return Math.floor(shares * 10_000 + 1e-7) / 10_000;
}

export function liquidationValue(stock, shares, fee = 0) {
  return shares > 0 ? quoteSell(stock, shares, fee).aura : 0;
}

export class AmmError extends Error {
  status = 400;
}
