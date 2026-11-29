import { WatchlistStar } from './WatchlistStar.jsx'
// Meme Age card for the portfolio (backend: GET /api/game/age, see backend/src/memeAge.js).
// A just-for-fun stat: how good a trader you are. 16 years = up 10%+ on your trades,
// 58 = break-even, 100 = down 10% or worse. It doesn't change any rewards.
import { IconHourglass, IconTrendingUp } from '@tabler/icons-react'
import { useEffect } from 'react'
import { api } from '../lib/api.js'
import { MAX_AGE, MIN_AGE, ageQuip, ageTitle } from '../lib/game.js'
import { href, usePoll } from '../lib/hooks.js'
import { fmtSigned } from '../lib/format.js'
import { Card, Change, MemeAvatar, Quip, Skeleton, textFor } from './ui.jsx'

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
        <span>Good traders stay young. Bad ones turn into boomers.</span>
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
          {age.returnPct != null && (
            <div className="mt-1 text-sm text-ink-400">
              Trading return{' '}
              <Change pct={age.returnPct} className="text-sm" />{' '}
              <span className={`num ${textFor(age.pnl)}`}>({fmtSigned(age.pnl)})</span>
            </div>
          )}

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
              <span>{MIN_AGE} · up 10%+</span>
              <span>break-even</span>
              <span>{MAX_AGE} · down 10%+</span>
            </div>
          </div>

          <Quip className="mt-3 block text-sm">{ageQuip(years)}</Quip>
        </div>

        {/* how each holding is doing + today's risers */}
        <div className="space-y-4">
          {age.holdings.length > 0 && (
            <div>
              <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-ink-400">Your holdings</div>
              <ul className="space-y-1.5">
                {age.holdings.slice(0, 4).map((h) => (
                  <li key={h.symbol} className="flex items-center gap-2.5 text-sm">
                    <WatchlistStar symbol={h.symbol} />
                    <a href={href.stock(h.symbol)} className="w-16 shrink-0 font-medium hover:underline">
                      {h.symbol}
                    </a>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-800" title={`${Math.round(h.weight * 100)}% of your holdings`}>
                      <div className="h-full rounded-full bg-meme-yellow" style={{ width: `${h.weight * 100}%` }} />
                    </div>
                    <span className="num w-10 shrink-0 text-right text-xs text-ink-400">{Math.round(h.weight * 100)}%</span>
                    <Change pct={h.gainPct} className="w-16 shrink-0 justify-end text-xs" />
                  </li>
                ))}
              </ul>
              <div className="mt-1 text-[10px] text-ink-400">bar = share of your holdings · gain if you sold now, fees included</div>
            </div>
          )}
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-400">
              <IconTrendingUp size={12} /> Trending now
            </div>
            <div className="flex flex-wrap gap-2">
              {age.topRisers.map((t) => (
                <span key={t.symbol} className="inline-flex items-center gap-1.5">
                  <WatchlistStar symbol={t.symbol} />
                  <a
                    href={href.stock(t.symbol)}
                    className="inline-flex items-center gap-2 rounded-full bg-ink-800 py-1 pl-1 pr-3 text-xs ring-1 ring-ink-600 transition hover:ring-meme-violet/60"
                  >
                    <MemeAvatar symbol={t.symbol} size="sm" round />
                    <span className="font-medium text-ink-100">{t.symbol}</span>
                    <Change pct={t.changePercent24h} className="text-xs" />
                  </a>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Card>
  )
}
