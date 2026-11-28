// #4 Portfolio: your holdings are the main view (value, profit/loss, 24h move, allocation),
// with a compact summary on top and the friends panel (feed, inbox, friends) alongside.
import {
  IconArrowsSort,
  IconBriefcase,
  IconChartPie,
  IconPackage,
  IconSparkles,
} from '@tabler/icons-react'
import { useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtPct, fmtPrice, fmtShares, fmtSigned, timeAgo } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { memeLook } from '../lib/memes.js'
import { useStore } from '../lib/store.jsx'
import { Sparkline, withNow } from '../components/charts.jsx'
import { useHistories } from '../components/market.jsx'
import { SocialPanel } from '../components/social.jsx'
import { Button, Card, Change, MemeAvatar, SectionTitle, Skeleton, textFor } from '../components/ui.jsx'

const STARTING_AURA = 1_000_000

const SORTS = [
  { id: 'value', label: 'Value', fn: (a, b) => b.value - a.value },
  { id: 'gain', label: 'Top gains', fn: (a, b) => b.profit - a.profit },
  { id: 'loss', label: 'Top losses', fn: (a, b) => a.profit - b.profit },
  { id: 'day', label: '24h move', fn: (a, b) => (b.day ?? 0) - (a.day ?? 0) },
  { id: 'name', label: 'A–Z', fn: (a, b) => a.name.localeCompare(b.name) },
]

export function PortfolioPage() {
  const { user, portfolio: p, stocks, openAuth } = useStore()
  const [sort, setSort] = useState('value')
  // Trades only change when you trade, which always changes your aura.
  const trades = usePoll(() => (user ? api.trades(8).then((d) => d.trades) : Promise.resolve(null)), 15000, [user?.id, p?.aura])
  const histories = useHistories(p?.holdings.map((h) => h.symbol) ?? [])

  if (user === undefined) return null
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <IconBriefcase size={64} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Your portfolio</h1>
        <p className="mt-2 text-ink-300">Log in to track your trades and see what your friends are buying and selling.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => openAuth('register')}>Sign up</Button>
          <Button variant="secondary" onClick={() => openAuth('login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  // Enrich holdings with the 24h move from the live stock list and their share of the bag.
  const dayBySymbol = Object.fromEntries((stocks ?? []).map((s) => [s.symbol, s.changePercent24h]))
  const holdings = (p?.holdings ?? []).map((h) => ({
    ...h,
    day: dayBySymbol[h.symbol] ?? null,
    pct: h.avgCost ? ((h.price - h.avgCost) / h.avgCost) * 100 : 0,
    weight: p.holdingsValue ? (h.sellValue / p.holdingsValue) * 100 : 0,
  }))
  holdings.sort(SORTS.find((s) => s.id === sort).fn)

  const totalProfit = holdings.reduce((sum, h) => sum + h.profit, 0)
  const totalCost = holdings.reduce((sum, h) => sum + h.avgCost * h.shares, 0)
  const pnl = p ? p.netWorth - STARTING_AURA : 0
  const best = holdings.length ? holdings.reduce((a, b) => (b.pct > a.pct ? b : a)) : null
  const worst = holdings.length ? holdings.reduce((a, b) => (b.pct < a.pct ? b : a)) : null

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Summary strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-card bg-ink-700 ring-1 ring-ink-700 lg:grid-cols-4">
        <Stat label={<><IconSparkles size={12} className="inline -mt-0.5" /> Aura balance</>} loading={!p}>
          <span className="text-aura">{p && fmtAura(p.aura)}</span>
        </Stat>
        <Stat label="Holdings if sold" loading={!p}>
          {p && fmtAura(p.holdingsValue)}
        </Stat>
        <Stat label="Unrealised P&L" loading={!p}>
          <span className={textFor(totalProfit)}>{fmtSigned(totalProfit)}</span>
          {totalCost > 0 && <span className="block text-xs sm:ml-2 sm:inline"><Change pct={(totalProfit / totalCost) * 100} /></span>}
        </Stat>
        <Stat label="Net worth" loading={!p}>
          {p && fmtAura(p.netWorth)}
          <span className={`block text-xs sm:ml-2 sm:inline ${textFor(pnl)}`}>{fmtSigned(pnl)}</span>
        </Stat>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* ---------- main: holdings ---------- */}
        <section className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Your holdings</h1>
              <p className="text-sm text-ink-400">
                {p ? (
                  <>
                    {holdings.length} {holdings.length === 1 ? 'meme' : 'memes'} · @{user.username} ·{' '}
                    <span className="num text-aura">{fmtAura(p.aura)}</span> liquid aura
                  </>
                ) : (
                  'Loading…'
                )}
              </p>
            </div>
            {holdings.length > 1 && (
              <div className="-mx-4 flex max-w-[calc(100%+2rem)] items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:max-w-none sm:rounded-full sm:bg-ink-900 sm:p-1 sm:ring-1 sm:ring-ink-700">
                <IconArrowsSort size={14} className="ml-2 text-ink-400" aria-hidden />
                {SORTS.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSort(s.id)}
                    className={`shrink-0 cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-xs transition ${
                      sort === s.id ? 'bg-ink-100 font-medium text-ink-950' : 'text-ink-400 hover:text-ink-100'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!p ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-44 rounded-card" />
              ))}
            </div>
          ) : holdings.length === 0 ? (
            <Card className="px-6 py-16 text-center">
              <IconPackage size={44} stroke={1.5} className="mx-auto text-ink-400" />
              <p className="mt-3 font-medium">You don’t own any shares yet</p>
              <p className="mt-1 text-sm text-ink-400">Explore the market to find a meme you’d like to buy.</p>
              <a href={href.market} className="mt-5 inline-block">
                <Button>Browse the market</Button>
              </a>
            </Card>
          ) : (
            <>
              {/* Allocation bar */}
              <Card className="p-4">
                <div className="mb-2.5 flex items-center justify-between text-xs text-ink-400">
                  <span className="inline-flex items-center gap-1.5">
                    <IconChartPie size={14} /> Allocation
                  </span>
                  {best && worst && best !== worst && (
                    <span className="hidden sm:inline">
                      Best <span className="font-medium text-ink-100">${best.symbol}</span>{' '}
                      <Change pct={best.pct} className="text-xs" /> · Worst{' '}
                      <span className="font-medium text-ink-100">${worst.symbol}</span>{' '}
                      <Change pct={worst.pct} className="text-xs" />
                    </span>
                  )}
                </div>
                <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                  {holdings.map((h) => (
                    <a
                      key={h.symbol}
                      href={href.stock(h.symbol)}
                      title={`${h.name}: ${h.weight.toFixed(1)}%`}
                      className="h-full transition hover:brightness-125"
                      style={{ width: `${Math.max(h.weight, 0.8)}%`, background: memeLook(h.symbol).from }}
                    />
                  ))}
                </div>
              </Card>

              {/* Holding cards */}
              <div className="grid gap-3 sm:grid-cols-2">
                {holdings.map((h) => (
                  <HoldingCard key={h.symbol} h={h} points={histories?.[h.symbol]} />
                ))}
              </div>
            </>
          )}

          {/* Recent trades */}
          <div className="pt-2">
            <SectionTitle>Recent trades</SectionTitle>
            <Card className="divide-y divide-ink-800">
              {!trades.data ? (
                <div className="p-4">
                  <Skeleton className="h-10" />
                </div>
              ) : trades.data.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-ink-400">You haven’t bought or sold any shares yet.</p>
              ) : (
                trades.data.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                    <MemeAvatar symbol={t.symbol} size="sm" />
                    <div className="min-w-0 flex-1 text-sm">
                      <span className={t.side === 'buy' ? 'text-up' : 'text-down'}>{t.side === 'buy' ? 'Bought' : 'Sold'}</span>{' '}
                      <span className="num">{fmtShares(t.shares)}</span>{' '}
                      <a href={href.stock(t.symbol)} className="font-medium hover:underline">
                        ${t.symbol}
                      </a>
                      <span className="text-ink-400">
                        {' '}
                        @ <span className="num">{fmtPrice(t.price_per_share)}</span> · {timeAgo(t.created_at.replace(' ', 'T') + 'Z')}
                      </span>
                    </div>
                    <span className={`num text-sm ${t.side === 'buy' ? 'text-ink-300' : 'text-up'}`}>
                      {t.side === 'buy' ? '−' : '+'}
                      {fmtAura(t.aura_amount)}
                    </span>
                  </div>
                ))
              )}
            </Card>
          </div>
        </section>

        {/* ---------- side: friends ---------- */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <SocialPanel />
        </aside>
      </div>
    </div>
  )
}

function Stat({ label, loading, children }) {
  return (
    <div className="bg-ink-900 px-5 py-4">
      <div className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{label}</div>
      <div className="num mt-1.5 text-xl font-semibold tracking-tight">{loading ? <Skeleton className="h-7 w-28" /> : children}</div>
    </div>
  )
}

function HoldingCard({ h, points }) {
  const up = h.profit > 0
  const down = h.profit < 0
  return (
    <a
      href={href.stock(h.symbol)}
      className={`group relative block overflow-hidden rounded-card bg-ink-900 p-4 ring-1 transition hover:-translate-y-0.5 ${
        up ? 'ring-up/25 hover:ring-up/50' : down ? 'ring-down/25 hover:ring-down/50' : 'ring-ink-700 hover:ring-ink-600'
      }`}
    >
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b ${up ? 'from-brand-deep/25' : down ? 'from-down-deep/30' : 'from-ink-800/40'} to-transparent`}
      />
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <MemeAvatar symbol={h.symbol} size="md" />
          <div className="min-w-0">
            <div className="truncate font-medium group-hover:underline">{h.name}</div>
            <div className="text-xs text-ink-400">
              ${h.symbol} · <span className="num">{fmtShares(h.shares)}</span> shares
            </div>
          </div>
        </div>
        {h.day != null && <Change pct={h.day} chip />}
      </div>

      <div className="relative mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="num text-2xl font-semibold tracking-tight">{fmtAura(h.value)}</div>
          <div className={`num mt-0.5 text-sm ${textFor(h.profit)}`}>
            {fmtSigned(h.profit)} <span className="opacity-80">({fmtPct(h.pct)})</span>
          </div>
        </div>
        <Sparkline points={withNow(points, h.price)} className="h-10 w-24" />
      </div>

      <div className="relative mt-4 grid grid-cols-3 gap-2 border-t border-ink-800 pt-3 text-xs">
        <Mini label="Bought at" value={fmtPrice(h.avgCost)} />
        <Mini label="Price" value={fmtPrice(h.price)} />
        <Mini label="Share of holdings" value={`${h.weight.toFixed(1)}%`} />
      </div>
    </a>
  )
}

function Mini({ label, value }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-ink-400">{label}</div>
      <div className="num mt-0.5 text-ink-100">{value}</div>
    </div>
  )
}
