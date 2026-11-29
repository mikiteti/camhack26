// Net worth at market prices: liquid aura + every holding at its current price (+ open shorts).
// The backend's portfolio.netWorth is the sell-everything value instead (after fees and slippage).
export function marketWorth(p) {
  if (!p) return null
  return p.aura + (p.holdings ?? []).reduce((sum, h) => sum + h.value, 0) + (p.shortValue ?? 0)
}
