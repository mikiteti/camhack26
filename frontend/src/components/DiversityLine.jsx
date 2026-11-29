import { WatchlistStar } from './WatchlistStar.jsx'
// How diversified your holdings are, as one horizontal line.
// Colours: a validated categorical palette (dataviz skill, dark steps, checked against the card
// surface #102227: CVD ΔE ≥ 8.4, normal-vision ΔE ≥ 19.3, contrast ≥ 3:1). The 7 biggest holdings
// get a slot; anything smaller folds into a grey "Other". Slots are handed out alphabetically
// within that group, so a stock keeps its colour when values shift.
import { useState } from 'react'
import { diversityQuip } from '../lib/fun.js'
import { fmtAura } from '../lib/format.js'
import { href } from '../lib/hooks.js'
import { Quip } from './ui.jsx'

const SERIES = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9']
const OTHER = '#6d8f86' // neutral, never a series hue

function segmentsFrom(holdings) {
  // Valued at what each holding would sell for (same basis as "Holdings if sold").
  const worth = (h) => h.sellValue ?? h.value
  const byValue = [...holdings].filter((h) => worth(h) > 0).sort((a, b) => worth(b) - worth(a))
  const top = byValue.slice(0, SERIES.length)
  const rest = byValue.slice(SERIES.length)
  const colourOf = Object.fromEntries(
    [...top].sort((a, b) => a.symbol.localeCompare(b.symbol)).map((h, i) => [h.symbol, SERIES[i]]),
  )
  const segs = top.map((h) => ({ key: h.symbol, label: `${h.symbol}`, name: h.name, value: worth(h), colour: colourOf[h.symbol], symbol: h.symbol }))
  if (rest.length) {
    segs.push({ key: 'other', label: 'Other', name: `${rest.length} smaller`, value: rest.reduce((s, h) => s + worth(h), 0), colour: OTHER })
  }
  const total = segs.reduce((s, x) => s + x.value, 0)
  return { total, segs: segs.map((s) => ({ ...s, pct: total ? s.value / total : 0 })) }
}

// "Effective number of memes" = 1 / Σ(weight²). 1 = everything in one stock;
// N equal holdings = N. Uses every holding, not just the top 7.
export function effectiveHoldings(holdings) {
  const worth = (h) => h.sellValue ?? h.value
  const total = holdings.reduce((s, h) => s + worth(h), 0)
  if (!total) return 0
  return 1 / holdings.reduce((s, h) => s + (worth(h) / total) ** 2, 0)
}

export function DiversityLine({ holdings }) {
  const [active, setActive] = useState(null)
  const { segs } = segmentsFrom(holdings)
  if (!segs.length) return null
  const effective = effectiveHoldings(holdings)
  const biggest = segs.reduce((a, b) => (b.pct > a.pct ? b : a))
  const focus = segs.find((s) => s.key === active)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="text-sm text-ink-300">
          <span className="num text-lg font-semibold text-ink-100">{effective.toFixed(1)}</span> effective{' '}
          {effective >= 1.95 ? 'memes' : 'meme'}{' '}
          <span className="text-ink-400">across {holdings.length} held</span>
        </div>
        <Quip className="text-sm">{diversityQuip(effective, holdings.length, biggest)}</Quip>
      </div>

      {/* the line: one segment per holding, 2px surface gap between them */}
      <div
        className="flex h-4 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={`Diversity: ${segs.map((s) => `${s.label} ${(s.pct * 100).toFixed(1)}%`).join(', ')}`}
        onMouseLeave={() => setActive(null)}
      >
        {segs.map((s) => {
          const Seg = s.symbol ? 'a' : 'span'
          return (
            <Seg
              key={s.key}
              href={s.symbol ? href.stock(s.symbol) : undefined}
              title={`${s.label} · ${(s.pct * 100).toFixed(1)}% · ${fmtAura(s.value)}`}
              onMouseEnter={() => setActive(s.key)}
              className={`block h-full transition-opacity first:rounded-l-full last:rounded-r-full ${active && active !== s.key ? 'opacity-35' : ''}`}
              style={{ width: `${Math.max(s.pct * 100, 1)}%`, background: s.colour }}
            />
          )
        })}
      </div>

      {/* legend: every segment with its share (identity never by colour alone) */}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs" onMouseLeave={() => setActive(null)}>
        {segs.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            {s.symbol && <WatchlistStar symbol={s.symbol} />}
            <button
              type="button"
              onMouseEnter={() => setActive(s.key)}
              onFocus={() => setActive(s.key)}
              onClick={() => s.symbol && (window.location.hash = href.stock(s.symbol))}
              className={`inline-flex cursor-pointer items-center gap-1.5 transition-opacity ${active && active !== s.key ? 'opacity-40' : ''}`}
            >
              <span className="size-2.5 rounded-sm" style={{ background: s.colour }} aria-hidden />
              <span className="font-medium text-ink-100">{s.label}</span>
              <span className="num text-ink-400">{(s.pct * 100).toFixed(1)}%</span>
            </button>
          </span>
        ))}
        {focus && (
          <span className="num ml-auto text-ink-300">
            {focus.label}{focus.symbol && <WatchlistStar symbol={focus.symbol} className="mx-1" />}: {fmtAura(focus.value)}
          </span>
        )}
      </div>
    </div>
  )
}
