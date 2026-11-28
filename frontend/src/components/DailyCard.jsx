// "Today's trader card": a shareable 1200x675 PNG drawn on a canvas, entirely in the browser.
import { IconDownload, IconX } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { pnlQuip, rankFor } from '../lib/fun.js'
import { fmtAura, fmtPct, fmtSigned } from '../lib/format.js'
import { Button } from './ui.jsx'

const W = 1200
const H = 675
const C = {
  bg: '#0a171b',
  card: '#102227',
  line: '#27534f',
  sage: '#95ba95',
  mid: '#458162',
  text: '#eaf3ed',
  muted: '#a5bfb3',
  dim: '#6d8f86',
  up: '#6fd394',
  down: '#ea3323',
}
const FEE = 0.001 // matches backend config.tradeFee (0.1%)

function feesFrom(trades) {
  // The fee is added on top of buys and held back from sells.
  return trades.reduce((sum, t) => sum + (t.side === 'buy' ? (t.aura_amount * FEE) / (1 + FEE) : (t.aura_amount * FEE) / (1 - FEE)), 0)
}

function isToday(sqliteTime) {
  return new Date(sqliteTime.replace(' ', 'T') + 'Z').toDateString() === new Date().toDateString()
}

async function draw({ user, me, portfolio, trades, unlocked }) {
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const g = canvas.getContext('2d')
  const sans = '"Inter Tight", system-ui, sans-serif'
  const mono = '"JetBrains Mono", ui-monospace, monospace'

  // background + grid
  g.fillStyle = C.bg
  g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(149,186,149,0.07)'
  g.lineWidth = 1
  for (let x = 0; x <= W; x += 48) (g.beginPath(), g.moveTo(x, 0), g.lineTo(x, H), g.stroke())
  for (let y = 0; y <= H; y += 48) (g.beginPath(), g.moveTo(0, y), g.lineTo(W, y), g.stroke())
  const glow = g.createRadialGradient(W - 150, 80, 0, W - 150, 80, 520)
  glow.addColorStop(0, 'rgba(69,129,98,0.45)')
  glow.addColorStop(1, 'rgba(69,129,98,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, W, H)

  const pnl = portfolio.netWorth - 1_000_000
  const pnlPct = (pnl / 1_000_000) * 100
  const rank = rankFor(me)
  const today = trades.filter((t) => isToday(t.created_at))
  const holdings = portfolio.holdings.map((h) => ({ ...h, pct: h.avgCost ? ((h.price - h.avgCost) / h.avgCost) * 100 : 0 }))
  const best = holdings.length ? holdings.reduce((a, b) => (b.pct > a.pct ? b : a)) : null
  const worst = holdings.length ? holdings.reduce((a, b) => (b.pct < a.pct ? b : a)) : null

  // header
  g.fillStyle = C.sage
  g.font = `600 26px ${sans}`
  g.fillText('ÂuraFarm', 64, 84)
  const afterLogo = 64 + g.measureText('ÂuraFarm').width
  g.fillStyle = C.down
  g.fillText('·', afterLogo + 12, 84)
  g.fillStyle = C.muted
  g.font = `500 22px ${mono}`
  g.fillText(`DAILY TRADER CARD · ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}`, afterLogo + 36, 84)

  g.fillStyle = C.text
  g.font = `600 64px ${sans}`
  g.fillText(`@${user.username}`, 64, 175)
  if (rank) {
    g.font = `600 26px ${sans}`
    const label = rank.title.toUpperCase()
    const w = g.measureText(label).width + 40
    g.fillStyle = 'rgba(149,186,149,0.16)'
    g.beginPath()
    g.roundRect(64, 200, w, 46, 23)
    g.fill()
    g.fillStyle = C.sage
    g.fillText(label, 84, 232)
  }

  // big number
  g.fillStyle = C.dim
  g.font = `500 20px ${mono}`
  g.fillText('NET WORTH', 64, 320)
  g.fillStyle = C.text
  g.font = `600 84px ${mono}`
  g.fillText(fmtAura(portfolio.netWorth), 64, 405)
  g.fillStyle = pnl >= 0 ? C.up : C.down
  g.font = `600 30px ${mono}`
  g.fillText(`${fmtSigned(pnl)} (${fmtPct(pnlPct)})`, 64, 452)
  g.font = `italic 500 28px ${sans}`
  const quip = `"${pnlQuip(pnlPct)}"`
  const meme = g.createLinearGradient(64, 0, 64 + g.measureText(quip).width, 0)
  meme.addColorStop(0, '#ffd23f')
  meme.addColorStop(1, '#b18cff')
  g.fillStyle = meme
  g.fillText(quip, 64, 500)

  // stat boxes
  const stats = [
    ['TRADES TODAY', String(today.length)],
    ['AURA LOST TO FEES', fmtAura(feesFrom(today))],
    ['BEST', best ? `${best.symbol} ${fmtPct(best.pct)}` : '—'],
    ['WORST', worst ? `${worst.symbol} ${fmtPct(worst.pct)}` : '—'],
    ['BADGES', `${unlocked}/10`],
  ]
  const boxW = (W - 128 - 4 * 16) / 5
  stats.forEach(([label, value], i) => {
    const x = 64 + i * (boxW + 16)
    g.fillStyle = C.card
    g.strokeStyle = C.line
    g.beginPath()
    g.roundRect(x, 545, boxW, 82, 16)
    g.fill()
    g.stroke()
    g.fillStyle = C.dim
    g.font = `500 14px ${mono}`
    g.fillText(label, x + 18, 575)
    g.fillStyle = label === 'WORST' ? C.down : label === 'BEST' ? C.up : C.text
    g.font = `600 ${value.length > 14 ? 20 : 24}px ${mono}`
    g.fillText(value, x + 18, 610, boxW - 30)
  })

  // corner tag
  g.fillStyle = C.dim
  g.font = `500 16px ${mono}`
  g.textAlign = 'right'
  g.fillText('aura has no real value · prices are vibes', W - 64, 84)
  return canvas.toDataURL('image/png')
}

export function DailyCard({ user, me, portfolio, onClose }) {
  const [url, setUrl] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.trades(200), api.achievements()])
      .then(([t, a]) =>
        draw({ user, me, portfolio, trades: t.trades, unlocked: a.achievements.filter((x) => x.unlocked).length }),
      )
      .then((u) => !cancelled && setUrl(u))
      .catch((e) => !cancelled && setError(e.message))
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKey)
    }
  }, [user, me, portfolio, onClose])

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-ink-950/85 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Today's trader card" className="relative w-full max-w-3xl animate-pop-in rounded-3xl bg-ink-900 p-5 ring-1 ring-ink-700">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Today's trader card</h2>
          <button onClick={onClose} aria-label="Close" className="grid size-8 cursor-pointer place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-ink-100">
            <IconX size={16} />
          </button>
        </div>
        {error ? (
          <p className="text-sm text-down">{error}</p>
        ) : url ? (
          <img src={url} alt={`Trader card for @${user.username}`} className="w-full rounded-2xl ring-1 ring-ink-700" />
        ) : (
          <div className="aspect-[16/9] w-full animate-pulse rounded-2xl bg-ink-800" />
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-400">Download it and post it in the group chat. Bragging (or crying) encouraged.</p>
          <a href={url ?? undefined} download={`aurafarm-${user.username}-${new Date().toISOString().slice(0, 10)}.png`}>
            <Button disabled={!url}>
              <IconDownload size={16} /> Download PNG
            </Button>
          </a>
        </div>
      </div>
    </div>
  )
}
