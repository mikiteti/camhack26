const priceFmt = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const smallPriceFmt = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const compactFmt = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 })
const sharesFmt = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 })

// Aura amounts carry the aura sign, like a currency: Â1,234.50
export const AURA = 'Â'
export const fmtPrice = (n) => AURA + (Math.abs(n) < 10 ? smallPriceFmt : priceFmt).format(n ?? 0)
export const fmtAura = (n) => AURA + priceFmt.format(n ?? 0)
export const fmtCompact = (n) => AURA + compactFmt.format(n ?? 0)
export const fmtShares = (n) => sharesFmt.format(n ?? 0)

export const fmtPct = (n) => `${n > 0 ? '+' : ''}${(n ?? 0).toFixed(2)}%`
export const fmtSigned = (n, fmt = fmtAura) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n ?? 0))}`

export const direction = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat')

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return `${Math.floor(s)}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}
