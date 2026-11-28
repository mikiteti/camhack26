// Meme Age card for the portfolio (backend: GET /api/game/age, see backend/src/memeAge.js).
// A just-for-fun stat: how aligned your holdings are with today's biggest risers.
// 16 years = perfectly on trend, 100 = the opposite. It doesn't change any rewards.
import { IconHourglass, IconTrendingUp } from '@tabler/icons-react'
import { useEffect } from 'react'
import { api } from '../lib/api.js'
import { MAX_AGE, MIN_AGE, ageQuip, ageTitle } from '../lib/game.js'
import { href, usePoll } from '../lib/hooks.js'
import { Card, Change, MemeAvatar, Quip, Skeleton } from './ui.jsx'

export function MemeAgeCard({ refreshKey }) {
  const { data: age, error, refresh } = usePoll(() => api.memeAge().then((d) => d.age), 20000)
  // Refresh in place when your holdings change, instead of blanking the card.
  useEffect(() => {
    refresh()
  }, [refreshKey, refresh])

  if (error) return null
  if (!age) return <Skeleton className="h-56 rounded-card" />

  const years = age.years
  const markerPct = years == null ? null : ((years - MIN_AGE) / (MAX_AGE - MIN_AGE)) * 100

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-400">
        <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider">
          <IconHourglass size={14} /> Meme Age
        </span>
        <span>How on-trend your holdings are vs today's biggest risers</span>
      </div>

      <div className="grid gap-6 md:grid-cols-[1.1fr_1fr]">
        {/* age + scale */}
        <div>
          {years == null ? (
            <div className="text-4xl font-semibold tracking-tight text-ink-300">—</div>
          ) : (
            <div className="num text-5xl font-semibold tracking-tight">
              {years}
              <span className="ml-2 text-lg font-normal text-ink-400">years old</span>
            </div>
          )}
          <div className="meme-text mt-1 text-lg font-semibold">{ageTitle(years)}</div>

          {/* 16 to 100 years */}
          <div className="mt-6">
            <div className="relative h-3 rounded-full bg-ink-700">
              {markerPct != null && (
                <div
                  className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-950 ring-[3px] ring-ink-100 transition-all duration-700"
                  style={{ left: `${markerPct}%` }}
                  title={`${years} years`}
                />
              )}
            </div>
            <div className="num mt-2 flex justify-between text-[10px] text-ink-400">
              <span>{MIN_AGE} · on trend</span>
              <span>{MAX_AGE} · off trend</span>
            </div>
          </div>

          <Quip className="mt-3 block text-sm">{ageQuip(years)}</Quip>
        </div>

        {/* holdings' trendiness + what to buy to get younger */}
        <div className="space-y-4">
          {age.holdings.length > 0 && (
            <div>
              <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-ink-400">Your holdings' trendiness</div>
              <ul className="space-y-1.5">
                {age.holdings.slice(0, 4).map((h) => (
                  <li key={h.symbol} className="flex items-center gap-2.5 text-sm">
                    <a href={href.stock(h.symbol)} className="w-16 shrink-0 font-medium hover:underline">
                      {h.symbol}
                    </a>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-800" title={`Trendiness ${Math.round(h.trend * 100)}%`}>
                      <div className="h-full rounded-full bg-meme-yellow" style={{ width: `${h.trend * 100}%` }} />
                    </div>
                    <span className="num w-10 shrink-0 text-right text-xs text-ink-400">{Math.round(h.weight * 100)}%</span>
                    <Change pct={h.changePercent24h} className="w-16 shrink-0 justify-end text-xs" />
                  </li>
                ))}
              </ul>
              <div className="mt-1 text-[10px] text-ink-400">bar = trendiness · % = share of your holdings · 24h move</div>
            </div>
          )}
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-400">
              <IconTrendingUp size={12} /> Trending now: buy to get younger
            </div>
            <div className="flex flex-wrap gap-2">
              {age.topRisers.map((t) => (
                <a
                  key={t.symbol}
                  href={href.stock(t.symbol)}
                  className="inline-flex items-center gap-2 rounded-full bg-ink-800 py-1 pl-1 pr-3 text-xs ring-1 ring-ink-600 transition hover:ring-meme-violet/60"
                >
                  <MemeAvatar symbol={t.symbol} size="sm" round />
                  <span className="font-medium text-ink-100">{t.symbol}</span>
                  <Change pct={t.changePercent24h} className="text-xs" />
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Card>
  )
}
