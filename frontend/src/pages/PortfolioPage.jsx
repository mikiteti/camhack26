// #4 Portfolio: aura balance, net worth and P&L vs the 1,000,000 starting aura, holdings, recent trades.
import { IconBriefcase, IconPackage, IconSparkles } from '@tabler/icons-react'
import { api } from '../lib/api.js'
import { fmtAura, fmtPct, fmtPrice, fmtShares, fmtSigned, timeAgo } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { Button, Card, Change, MemeAvatar, SectionTitle, Skeleton, textFor } from '../components/ui.jsx'

const STARTING_AURA = 1_000_000

export function PortfolioPage() {
  const { user, portfolio: p, openAuth } = useStore()
  // Trades only change when you trade, which always changes your aura.
  const trades = usePoll(() => (user ? api.trades(20).then((d) => d.trades) : Promise.resolve(null)), 15000, [user?.id, p?.aura])

  if (user === undefined) return null
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <IconBriefcase size={64} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Your bags live here</h1>
        <p className="mt-2 text-ink-300">Log in to see your aura, holdings and profit.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => openAuth('register')}>Sign up</Button>
          <Button variant="secondary" onClick={() => openAuth('login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  const pnl = p ? p.netWorth - STARTING_AURA : 0
  const pnlPct = (pnl / STARTING_AURA) * 100
  const cashShare = p && p.netWorth ? (p.aura / p.netWorth) * 100 : 100

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">

      {/* Headline */}
      <Card className="relative overflow-hidden p-6 sm:p-8">
        <div className="absolute inset-0 grid-bg opacity-50" />
        <div
          className={`absolute -right-24 -top-24 size-72 rounded-full blur-3xl ${pnl >= 0 ? 'bg-up/15' : 'bg-down/15'}`}
        />
        <div className="relative grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
          {/* Headline = aura balance: the exact same number as the navbar pill. */}
          <div>
            <div className="text-sm text-ink-400">@{user.username} · <IconSparkles size={14} className="inline -mt-0.5" /> Aura balance</div>
            {p ? (
              <div className="num mt-2 text-5xl font-semibold tracking-tight text-aura sm:text-6xl">
                {fmtAura(p.aura)}
                <span className="ml-2 text-xl opacity-70">aura</span>
              </div>
            ) : (
              <Skeleton className="mt-2 h-14 w-72" />
            )}
            {p && (
              <div className="mt-3 text-sm text-ink-400">Available to spend on memes</div>
            )}
          </div>

          {/* Net worth = balance + value of holdings, shown separately. */}
          {p && (
            <div className="w-full md:w-80">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-ink-400">Net worth (balance + holdings)</span>
                <span className="num text-lg font-semibold">{fmtAura(p.netWorth)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2 text-xs">
                <span className={`num font-medium ${textFor(pnl)}`}>{fmtSigned(pnl)}</span>
                <Change pct={pnlPct} chip />
                <span className="text-ink-400">vs starting {STARTING_AURA.toLocaleString('en-GB')}</span>
              </div>
              <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-ink-800">
                <div className="h-full bg-aura" style={{ width: `${cashShare}%` }} />
                <div className="h-full bg-accent" style={{ width: `${100 - cashShare}%` }} />
              </div>
              <div className="num mt-2 flex justify-between text-xs">
                <span className="text-aura">Balance {fmtAura(p.aura)}</span>
                <span className="text-accent">Holdings {fmtAura(p.holdingsValue)}</span>
              </div>
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* Holdings */}
        <section className="min-w-0">
          <SectionTitle aside={p && <span className="text-sm text-ink-400">{p.holdings.length} {p.holdings.length === 1 ? 'meme' : 'memes'}</span>}>
            Holdings
          </SectionTitle>
          <Card className="overflow-hidden">
            {!p ? (
              <div className="space-y-2 p-5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-12" />
                ))}
              </div>
            ) : p.holdings.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <IconPackage size={44} stroke={1.5} className="mx-auto text-ink-400" />
                <p className="mt-3 text-ink-300">No bags yet.</p>
                <a href={href.market} className="mt-4 inline-block">
                  <Button>Browse the market</Button>
                </a>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase tracking-wider text-ink-400">
                      <th className="py-3 pl-5 pr-3 text-left font-medium">Meme</th>
                      <th className="py-3 pr-3 text-right font-medium">Shares</th>
                      <th className="py-3 pr-3 text-right font-medium">Avg cost</th>
                      <th className="py-3 pr-3 text-right font-medium">Price</th>
                      <th className="py-3 pr-3 text-right font-medium">Value</th>
                      <th className="py-3 pr-5 text-right font-medium">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...p.holdings]
                      .sort((a, b) => b.value - a.value)
                      .map((h) => {
                        const pct = h.avgCost ? ((h.price - h.avgCost) / h.avgCost) * 100 : 0
                        return (
                          <tr key={h.symbol} className="border-t border-ink-800 transition hover:bg-ink-800/40">
                            <td className="py-3 pl-5 pr-3">
                              <a href={href.stock(h.symbol)} className="flex items-center gap-3 hover:underline">
                                <MemeAvatar symbol={h.symbol} size="sm" />
                                <div>
                                  <div className="font-medium">{h.name}</div>
                                  <div className="text-xs text-ink-400">${h.symbol}</div>
                                </div>
                              </a>
                            </td>
                            <td className="num py-3 pr-3 text-right">{fmtShares(h.shares)}</td>
                            <td className="num py-3 pr-3 text-right text-ink-300">{fmtPrice(h.avgCost)}</td>
                            <td className="num py-3 pr-3 text-right">{fmtPrice(h.price)}</td>
                            <td className="num py-3 pr-3 text-right">{fmtAura(h.value)}</td>
                            <td className={`num py-3 pr-5 text-right ${textFor(h.profit)}`}>
                              {fmtSigned(h.profit)}
                              <div className="text-xs opacity-80">{fmtPct(pct)}</div>
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </section>

        {/* Recent trades */}
        <section>
          <SectionTitle>Recent trades</SectionTitle>
          <Card className="p-2">
            {!trades.data ? (
              <div className="space-y-2 p-3">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
            ) : trades.data.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-ink-400">Your trades will show up here.</p>
            ) : (
              <ul>
                {trades.data.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-ink-800/50">
                    <span
                      className={`grid size-8 place-items-center rounded-full text-xs font-bold ${
                        t.side === 'buy' ? 'bg-up/15 text-up' : 'bg-down/15 text-down'
                      }`}
                    >
                      {t.side === 'buy' ? 'B' : 'S'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">
                        <span className="capitalize">{t.side === 'buy' ? 'Bought' : 'Sold'}</span>{' '}
                        <span className="num">{fmtShares(t.shares)}</span>{' '}
                        <a href={href.stock(t.symbol)} className="font-medium hover:underline">
                          ${t.symbol}
                        </a>
                      </div>
                      <div className="text-xs text-ink-400">
                        @ <span className="num">{fmtPrice(t.price_per_share)}</span> · {timeAgo(t.created_at.replace(' ', 'T') + 'Z')}
                      </div>
                    </div>
                    <span className={`num text-sm ${t.side === 'buy' ? 'text-ink-300' : 'text-up'}`}>
                      {t.side === 'buy' ? '−' : '+'}
                      {fmtAura(t.aura_amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      </div>
    </div>
  )
}
