// #2 Buy / Sell ticket with a live quote from GET /stocks/:symbol/quote.
import { IconCash, IconInfoCircle, IconRocket } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api, cachedHistory, maxAffordableShares } from '../lib/api.js'
import { IMPACT_LABELS } from '../lib/fun.js'
import { fmtAura, fmtPct, fmtPrice, fmtShares } from '../lib/format.js'
import { memeLook } from '../lib/memes.js'
import { useStore } from '../lib/store.jsx'
import { Confetti } from './Confetti.jsx'
import { TradeMoment } from './TradeMoment.jsx'
import { Aura, Button, Card, ErrorNote } from './ui.jsx'

const PRESETS = [1, 10, 100]

// Price impact = how far this trade moves the price. Drives the meter colour.
function impactLevel(pct) {
  const a = Math.abs(pct)
  if (a < 1) return { label: IMPACT_LABELS.low, color: 'bg-up', text: 'text-up', width: Math.max(6, a * 30) }
  if (a < 5) return { label: IMPACT_LABELS.medium, color: 'bg-amber-400', text: 'text-amber-400', width: 30 + (a - 1) * 10 }
  return { label: IMPACT_LABELS.high, color: 'bg-down', text: 'text-down', width: Math.min(100, 70 + (a - 5) * 3) }
}

function useDebounced(value, ms) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

const TODAY_KEY = 'memex:lastTradeDay'
function firstTradeToday() {
  try {
    const today = new Date().toDateString()
    if (localStorage.getItem(TODAY_KEY) === today) return false
    localStorage.setItem(TODAY_KEY, today)
    return true
  } catch {
    return false
  }
}

// Which over-the-top reaction a finished trade deserves (null = just the normal confetti).
async function momentFor({ side, trade, auraBefore, avgCost, symbol }) {
  if (side === 'buy') {
    if (trade.aura >= 100_000 || trade.aura >= auraBefore * 0.1) {
      return { kind: 'moon', sub: `${fmtAura(trade.aura)} aura into Â${symbol}. No brakes.` }
    }
    return null
  }
  if (avgCost && trade.pricePerShare < avgCost) {
    const loss = (avgCost - trade.pricePerShare) * trade.shares
    return { kind: 'skill', sub: `Sold Â${symbol} for a ${fmtAura(loss)} aura loss` }
  }
  const points = await cachedHistory(symbol, '24h', 0)
  const high = Math.max(...points.map((p) => p.price), trade.priceBefore)
  if (points.length > 2 && trade.priceBefore >= high * 0.995) {
    return { kind: 'top', sub: `Sold Â${symbol} at the 24h high` }
  }
  return null
}

export function TradeTicket({ stock, owned = 0, avgCost = null, onTraded }) {
  const { user, aura, openAuth, afterTrade } = useStore()
  const [side, setSide] = useState('buy')
  const [input, setInput] = useState('10')
  const [quote, setQuote] = useState(null)
  const [quoteError, setQuoteError] = useState(null)
  const [tradeError, setTradeError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [celebrate, setCelebrate] = useState(null) // { key, text }
  const [moment, setMoment] = useState(null) // full-screen reaction, see TradeMoment

  const shares = Number(input)
  const validShares = Number.isFinite(shares) && shares > 0 && Math.round(shares * 10000) === shares * 10000
  const debouncedShares = useDebounced(validShares ? shares : null, 250)

  // Fetch a quote when the amount/side changes, and refresh it every 5 s since prices move.
  useEffect(() => {
    if (!debouncedShares) {
      setQuote(null)
      setQuoteError(null)
      return
    }
    let cancelled = false
    const load = () =>
      api
        .quote(stock.symbol, side, debouncedShares)
        .then((d) => !cancelled && (setQuote(d.quote), setQuoteError(null)))
        .catch((e) => !cancelled && (setQuote(null), setQuoteError(e.message)))
    load()
    const id = setInterval(load, 5000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [stock.symbol, side, debouncedShares])

  useEffect(() => setTradeError(null), [side, input])

  const maxShares = side === 'buy' ? (user ? maxAffordableShares(stock, aura) : 0) : owned
  const impactPct = quote ? ((quote.priceAfter - quote.priceBefore) / quote.priceBefore) * 100 : 0
  const impact = impactLevel(impactPct)
  const cantAfford = side === 'buy' && user && quote && quote.aura > aura
  const notEnoughShares = side === 'sell' && validShares && shares > owned + 1e-9

  const submit = async () => {
    if (!user) return openAuth('register')
    setBusy(true)
    setTradeError(null)
    try {
      const auraBefore = aura
      const res = side === 'buy' ? await api.buy(stock.symbol, shares) : await api.sell(stock.symbol, shares)
      afterTrade(res)
      const first = firstTradeToday()
      momentFor({ side, trade: res.trade, auraBefore, avgCost, symbol: stock.symbol }).then((m) => {
        if (m) setMoment({ ...m, key: Date.now() })
        else if (first) setMoment({ kind: 'open', key: Date.now() })
      })
      setCelebrate({
        key: Date.now(),
        text: side === 'buy' ? `Bought ${fmtShares(shares)} Â${stock.symbol}` : `Sold ${fmtShares(shares)} Â${stock.symbol}`,
        aura: res.trade.aura,
      })
      onTraded?.(res)
    } catch (e) {
      setTradeError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const isBuy = side === 'buy'

  return (
    <Card className="relative p-5">
      <TradeMoment moment={moment} onClose={() => setMoment(null)} />
      {celebrate && <Confetti key={celebrate.key} Icon={isBuy ? IconRocket : memeLook(stock.symbol).Icon} />}

      {/* side switch */}
      <div className="grid grid-cols-2 rounded-full bg-ink-800 p-1 ring-1 ring-ink-700">
        {['buy', 'sell'].map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={`cursor-pointer rounded-full py-2 text-sm font-semibold capitalize transition ${
              side === s ? (s === 'buy' ? 'bg-up text-ink-950' : 'bg-down text-white') : 'text-ink-400 hover:text-ink-100'
            }`}
          >
            {s === 'buy' ? 'Buy' : 'Sell'}
          </button>
        ))}
      </div>

      {/* amount */}
      <label className="mt-5 block">
        <div className="flex items-baseline justify-between text-xs text-ink-400">
          <span>Shares</span>
          {user && (
            <span>
              {isBuy ? (
                <>
                  Balance <Aura value={aura} />
                </>
              ) : (
                <>
                  You own <span className="num text-ink-100">{fmtShares(owned)}</span>
                </>
              )}
            </span>
          )}
        </div>
        <div className="mt-2 flex items-center rounded-2xl bg-ink-800 ring-1 ring-ink-600 focus-within:ring-2 focus-within:ring-accent">
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="num w-full min-w-0 bg-transparent px-4 py-3.5 text-2xl font-semibold outline-none"
            aria-label="Number of shares"
          />
          <span className="pr-4 text-sm font-medium text-ink-400">Â{stock.symbol}</span>
        </div>
      </label>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {PRESETS.map((n) => (
          <button
            key={n}
            onClick={() => setInput(String(n))}
            className={`num cursor-pointer rounded-xl py-2 text-sm ring-1 transition ${
              shares === n ? 'bg-ink-700 text-ink-100 ring-ink-500' : 'bg-ink-800/60 text-ink-300 ring-ink-700 hover:text-ink-100'
            }`}
          >
            {n}
          </button>
        ))}
        <button
          onClick={() => (user ? setInput(String(maxShares || 0)) : openAuth('register'))}
          disabled={user && !maxShares}
          className="cursor-pointer rounded-xl bg-accent-soft py-2 text-sm font-semibold text-accent ring-1 ring-accent/30 transition hover:bg-accent hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40"
          title={isBuy ? 'Fill in the most shares you can buy' : 'Fill in all the shares you own'}
        >
          Max
        </button>
      </div>

      {/* live quote */}
      <div className="mt-5 space-y-2.5 rounded-2xl bg-ink-950/60 p-4 text-sm ring-1 ring-ink-800">
        <QuoteRow label={isBuy ? 'You pay' : 'You get'}>
          {quote ? <Aura value={quote.aura} className="font-semibold" /> : <span className="text-ink-400">—</span>}
        </QuoteRow>
        <QuoteRow label="Avg price per share">
          <span className="num">{quote ? fmtPrice(quote.pricePerShare) : '—'}</span>
        </QuoteRow>
        <QuoteRow label="Price after trade">
          <span className="num">
            {quote ? (
              <>
                {fmtPrice(quote.priceAfter)}{' '}
                <span className={impactPct >= 0 ? 'text-up' : 'text-down'}>({fmtPct(impactPct)})</span>
              </>
            ) : (
              '—'
            )}
          </span>
        </QuoteRow>
        <QuoteRow label="Fee">
          <span className="num">{quote ? `${+(quote.fee * 100).toFixed(2)}%` : '0.1%'}</span>
        </QuoteRow>

        {/* price impact meter */}
        <div className="pt-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-ink-400" title="The estimated percentage change in the meme’s price after this trade.">
              Price impact <IconInfoCircle size={13} className="inline -mt-0.5" />
            </span>
            <span className={quote ? 'meme-text font-medium italic' : 'text-ink-400'}>{quote ? impact.label : '—'}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${quote ? impact.color : 'bg-ink-700'}`}
              style={{ width: quote ? `${impact.width}%` : '0%' }}
            />
          </div>
        </div>
      </div>

      {(quoteError || tradeError || cantAfford || notEnoughShares) && (
        <div className="mt-3">
          <ErrorNote>
            {tradeError ||
              (cantAfford && `Your balance of ${fmtAura(aura)} aura won’t cover this purchase.`) ||
              (notEnoughShares && `You own ${fmtShares(owned)} shares of ${stock.symbol}.`) ||
              quoteError}
          </ErrorNote>
        </div>
      )}

      <Button
        variant={isBuy ? 'buy' : 'sell'}
        className="mt-4 w-full py-3.5 text-base"
        onClick={submit}
        disabled={busy || (user && (!validShares || !quote || cantAfford || notEnoughShares))}
      >
        {!user
          ? 'Sign up to trade'
          : busy
            ? 'Placing trade…'
            : `${isBuy ? 'Buy' : 'Sell'} ${validShares ? fmtShares(shares) : ''} Â${stock.symbol}`}
      </Button>

      {celebrate && (
        <div key={celebrate.key} className="mt-3 animate-pop-in rounded-xl bg-up/10 px-4 py-3 text-center text-sm text-up ring-1 ring-up/25">
          {isBuy ? <IconRocket size={16} className="inline -mt-0.5" /> : <IconCash size={16} className="inline -mt-0.5" />} {celebrate.text} for <span className="num font-semibold">{fmtAura(celebrate.aura)}</span> aura
        </div>
      )}
    </Card>
  )
}

function QuoteRow({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-400">{label}</span>
      {children}
    </div>
  )
}
