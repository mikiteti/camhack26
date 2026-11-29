import { StockNameWithStar } from './WatchlistStar.jsx'
import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtPct, fmtPrice, fmtShares, fmtSigned } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { Button, Card, ErrorNote, SectionTitle, textFor } from './ui.jsx'
import { noAutofill } from '../lib/autofill.js'

const validShares = (n) => Number.isSafeInteger(n) && n > 0 // shares trade whole
const inputStyle = 'num w-full min-w-0 rounded-xl bg-ink-800 p-3 ring-1 ring-ink-600 focus:outline-accent'

export function ShortTicket({ stock, onTraded }) {
  const { user, openAuth, afterTrade } = useStore()
  const [input, setInput] = useState('10')
  const [confirmation, setConfirmation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [recent, setRecent] = useState(null)
  const shares = Number(input)
  const preview = usePoll(() => user && validShares(shares)
    ? api.shortQuote(stock.symbol, shares).then(({ quote }) => ({ ...quote, symbol: stock.symbol }))
    : Promise.resolve(null), 5000, [user?.id, stock.symbol, shares])
  const current = preview.data?.shares === shares && preview.data?.symbol === stock.symbol ? preview.data : null
  const quote = confirmation ?? current

  async function submit() {
    if (!user) return openAuth('register')
    if (!confirmation) {
      setConfirmation(current)
      setError(null)
      setRecent(null)
      return
    }
    setBusy(true)
    try {
      const result = await api.openShort(stock.symbol, confirmation)
      afterTrade(result)
      onTraded?.(result)
      setConfirmation(null)
      setRecent(result.id)
    } catch (err) {
      setConfirmation(null)
      setError(err.message)
      preview.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-5 space-y-4">
      <label className="block space-y-2 text-sm text-ink-300">
        <span>Shares to short</span>
        <input {...noAutofill} className={inputStyle} type="number" inputMode="numeric" min="1" step="1" value={input}
          disabled={busy} onChange={(e) => { setInput(e.target.value); setConfirmation(null); setError(null); setRecent(null) }} />
      </label>
      {quote && (
        <dl className="space-y-2 rounded-2xl bg-ink-950/60 p-4 text-sm ring-1 ring-ink-800">
          <Detail label="Average entry price">{fmtPrice(quote.pricePerShare)}</Detail>
          <Detail label="Collateral to lock">{fmtAura(quote.aura)}</Detail>
          <Detail label="Price after opening">
            {fmtPrice(quote.priceAfter)} ({fmtPct((quote.priceAfter / quote.priceBefore - 1) * 100)})
          </Detail>
          <Detail label="Estimated liquidation price">{fmtPrice(quote.liquidationPrice)}</Detail>
          <Detail label="Closes automatically after">{quote.durationHours}h</Detail>
          <Detail label="Trade fee">{+(quote.fee * 100).toFixed(4)}%</Detail>
        </dl>
      )}
      {confirmation && <p className="text-sm text-ink-300">Confirm {fmtShares(confirmation.shares)} shares of {stock.symbol}. You can lose up to {fmtAura(confirmation.aura)}.</p>}
      {(error || preview.error) && <ErrorNote>{error ?? preview.error.message}</ErrorNote>}
      <div className="flex gap-2">
        <Button variant="sell" className="flex-1" disabled={busy || (user && (!quote || (!confirmation && preview.error)))} onClick={submit}>
          {!user ? 'Sign up to short' : busy ? 'Opening…' : confirmation ? 'Confirm short' : 'Review short'}
        </Button>
        {confirmation && <Button variant="secondary" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</Button>}
      </div>
      {recent && <p role="status" className="text-sm text-up">Short opened. <a className="underline" href={href.portfolio}>View portfolio</a></p>}
    </div>
  )
}

function Detail({ label, children }) {
  return <div className="flex justify-between gap-3"><dt className="text-ink-400">{label}</dt><dd className="num text-right">{children}</dd></div>
}

function timeLeft(expiresAt, now) {
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000))
  if (!seconds) return 'Awaiting settlement'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor(seconds / 60) % 60
  return `${h}h ${m}m ${seconds % 60}s`
}

const reasons = {
  LIQUIDATED: 'Liquidated after the estimated buyback loss reached the collateral limit.',
  EXPIRED: 'Closed automatically at expiry.',
  DELISTED: 'Closed automatically when the meme was delisted.',
  CLOSE: 'Closed by you.',
}

// Your shorts, or (readOnly) someone else's open shorts on their profile.
export function ShortPositions({ positions, readOnly = false }) {
  const active = positions.filter((p) => p.status === 'OPEN')
  const settled = positions.filter((p) => p.status !== 'OPEN')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active.length) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active.length])

  return (
    <section>
      <SectionTitle>{readOnly ? 'Open shorts' : 'Short positions'}</SectionTitle>
      {!positions.length && <Card className="p-5 text-sm text-ink-400">You haven’t opened any short positions.</Card>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {active.map((p, i) => <ShortPosition key={p.id ?? i} position={p} now={now} readOnly={readOnly} />)}
      </div>
      {!!settled.length && (
        <details className="mt-3 rounded-card bg-ink-900 p-4 ring-1 ring-ink-700">
          <summary className="cursor-pointer text-sm">Recently settled shorts</summary>
          <ul className="mt-3 space-y-2 text-sm">
            {settled.map((p) => (
              <li key={p.id} className="flex justify-between gap-4 text-ink-300">
                <span>
                  <StockNameWithStar symbol={p.symbol}>
                    <a href={href.stock(p.symbol)} className="font-semibold hover:underline">{p.symbol}</a>
                  </StockNameWithStar> · {reasons[p.reason]}
                </span>
                <span className={`num shrink-0 ${textFor(p.realised)}`}>{fmtSigned(p.realised)} aura</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function ShortPosition({ position: p, now, readOnly }) {
  const { afterTrade, refreshPortfolio } = useStore()
  const [partial, setPartial] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const expires = Date.parse(p.expiresAt)
  const expired = expires <= now

  async function close(shares) {
    setBusy(true)
    setError(null)
    try {
      afterTrade(await api.closeShort(p.id, shares, p.revision))
      setPartial('')
    } catch (err) {
      setError(err.message)
      refreshPortfolio()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-3 p-4">
      {!readOnly && p.expiryWarning && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-down/10 px-3 py-2 text-sm text-down">
          <span>This short expires within an hour.</span>
          <button type="button" className="cursor-pointer underline" onClick={() => api.readShortExpiry(p.id)
            .then(refreshPortfolio).catch((err) => setError(err.message))}>Dismiss</button>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">
          <StockNameWithStar symbol={p.symbol}>
            <a href={href.stock(p.symbol)} className="hover:underline">{p.symbol}</a>
          </StockNameWithStar> · {fmtShares(p.shares)} shares
        </div>
        <span className={`num text-xs ${expires - now <= 3600000 ? 'text-down' : 'text-ink-400'}`}>{timeLeft(p.expiresAt, now)}</span>
      </div>
      <dl className="space-y-1 text-sm">
        <Detail label="Unrealised P&L"><span className={textFor(p.pnl)}>{fmtSigned(p.pnl)} aura ({fmtPct(p.pnlPct)})</span></Detail>
        <Detail label="Locked collateral">{fmtAura(p.collateral)}</Detail>
        <Detail label="Estimated aura returned">{fmtAura(p.equity)}</Detail>
        <Detail label="Entry price">{fmtPrice(p.entryPrice)}</Detail>
        <Detail label="Current market price">{fmtPrice(p.currentPrice)}</Detail>
        <Detail label="Estimated liquidation price">{fmtPrice(p.liquidationPrice)}</Detail>
      </dl>
      {!readOnly && <Button variant="sell" className="w-full" disabled={busy || expired} onClick={() => close(p.shares)}>Close short</Button>}
      {!readOnly && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); close(Number(partial)) }}>
        <input {...noAutofill} className={inputStyle} aria-label={`Shares of ${p.symbol} to close`} placeholder="Shares"
          type="number" inputMode="numeric" min="1" step="1" value={partial} onChange={(e) => setPartial(e.target.value)} />
        <Button variant="secondary" className="shrink-0" disabled={busy || expired || !validShares(Number(partial)) || Number(partial) >= p.shares}>Close part</Button>
      </form>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Card>
  )
}
