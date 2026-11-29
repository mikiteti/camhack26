import { StockNameWithStar, TraderWatchStar } from '../components/WatchlistStar.jsx'
// #4 Portfolio, top to bottom:
//   1. Your holdings (title, rank, today's card)
//   2. Liquid aura (spendable balance)
//   3. Holdings value (with unrealised P&L)
//      + Net worth: liquid aura + holdings at market price (plus open shorts), with the sell-everything value under it
//   4. Diversity line (how the value is spread across stocks)
//      + Meme Age (how good a trader they are; just for fun; shown on everyone's portfolio)
//   5. Your bought stocks (holding cards, sortable)
//   6. Badges
//   then recent trades at the bottom. Other people's portfolios (#/user/<name>) use the same view. Friends live on their own page (#/friends).
import { IconArrowsSort, IconAward, IconBriefcase, IconRocket, IconUsers, IconChartBar, IconGhost, IconPackage, IconPhoto, IconRobot, IconShoppingBag, IconSparkles, IconTrophy } from '@tabler/icons-react'
import { useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtCompact, fmtPct, fmtPrice, fmtShares, fmtSigned, timeAgo } from '../lib/format.js'
import { registerStockIcons } from '../lib/memeArtwork.js'
import { marketWorth } from '../lib/networth.js'
import { href, usePoll } from '../lib/hooks.js'
import { useStocks, useStore } from '../lib/store.jsx'
import { Sparkline, withNow } from '../components/charts.jsx'
import { useHistories } from '../components/market.jsx'
import { AchievementGrid } from '../components/Achievements.jsx'
import { DiversityLine } from '../components/DiversityLine.jsx'
import { MemeAgeCard } from '../components/MemeAge.jsx'
import { DailyCard } from '../components/DailyCard.jsx'
import { NetWorthChart } from '../components/NetWorthChart.jsx'
import { ShortPositions } from '../components/Shorts.jsx'
import { EMPTY, LOW_AURA, lowAuraQuip, pnlQuip, rankFor } from '../lib/fun.js'
import { Button, Card, Change, MemeAvatar, MemeTag, Quip, RankBadge, SectionTitle, Skeleton, textFor } from '../components/ui.jsx'

const SORTS = [
  { id: 'value', label: 'Value', fn: (a, b) => b.value - a.value },
  { id: 'gain', label: 'Top gains', fn: (a, b) => b.profit - a.profit },
  { id: 'loss', label: 'Top losses', fn: (a, b) => a.profit - b.profit },
  { id: 'day', label: '24h move', fn: (a, b) => (b.day ?? 0) - (a.day ?? 0) },
  { id: 'name', label: 'A–Z', fn: (a, b) => a.name.localeCompare(b.name) },
]

export function PortfolioPage() {
  const { user, portfolio: p, me, openAuth } = useStore()
  const [showCard, setShowCard] = useState(false)
  // Badges change when you trade (aura changes) or make friends; refresh on those and every 30 s.
  const achievements = usePoll(() => (user ? api.achievements().then((d) => d.achievements) : Promise.resolve(null)), 30000, [user?.id, p?.aura])
  // Trades only change when you trade, which always changes your aura.
  const trades = usePoll(() => (user ? api.trades(8).then((d) => d.trades) : Promise.resolve(null)), 15000, [user?.id, p?.aura])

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

  return (
    <PortfolioView
      own
      username={user.username}
      displayName={user.displayName}
      bio={user.bio}
      p={p}
      trades={trades.data}
      achievements={achievements.data}
      rankStats={me}
      action={
        p && (
          <button
            onClick={() => setShowCard(true)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-ink-800 px-2.5 py-0.5 text-xs text-ink-100 ring-1 ring-ink-600 transition hover:ring-accent"
          >
            <IconPhoto size={13} /> Today's card
          </button>
        )
      }
    >
      {showCard && p && <DailyCard user={user} me={me} portfolio={p} onClose={() => setShowCard(false)} />}
    </PortfolioView>
  )
}

// Anyone's portfolio, laid out like your own: #/user/<username>. Portfolios are public.
export function UserPage({ username }) {
  const { user } = useStore()
  const isMe = user && user.username.toLowerCase() === username.toLowerCase()
  const profile = usePoll(() => (isMe ? Promise.resolve(null) : api.user(username)), 15000, [username, isMe])
  if (isMe) return <PortfolioPage />
  if (profile.error) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <IconGhost size={64} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          {profile.error.status === 404 ? `No one called @${username}` : 'Couldn’t load this portfolio'}
        </h1>
        <a href={href.leaderboard} className="mt-4 inline-block text-accent hover:underline">
          Back to the leaderboard
        </a>
      </div>
    )
  }
  const d = profile.data
  return (
    <PortfolioView
      username={d?.user.username ?? username}
      displayName={d?.user.displayName}
      bio={d?.user.bio}
      isBot={d?.user.isBot}
      p={d?.portfolio}
      trades={d?.trades}
      rankStats={d?.stats}
      action={
        d && (
          <span className="text-xs">
            #{d.stats.rank} of {d.stats.of.toLocaleString('en-GB')} by net worth{d.user.isBot ? ' (bots included)' : ''}
          </span>
        )
      }
    />
  )
}

function PortfolioView({ own = false, username, displayName, bio, isBot = false, p, trades, achievements, rankStats, action, children }) {
  const { stocks } = useStocks()
  const [sort, setSort] = useState('value')
  const histories = useHistories(p?.holdings.map((h) => h.symbol) ?? [])

  // Enrich holdings with the 24h move from the live stock list and their share of the bag.
  const dayBySymbol = Object.fromEntries((stocks ?? []).map((s) => [s.symbol, s.changePercent24h]))
  const holdings = (p?.holdings ?? []).map((h) => ({
    ...h,
    day: dayBySymbol[h.symbol] ?? null,
    pct: h.avgCost ? ((h.price - h.avgCost) / h.avgCost) * 100 : 0,
    weight: p.holdingsValue ? ((h.sellValue ?? h.value) / p.holdingsValue) * 100 : 0,
  }))
  holdings.sort(SORTS.find((s) => s.id === sort).fn)

  const totalCost = holdings.reduce((sum, h) => sum + h.avgCost * h.shares, 0)
  const hasShorts = Math.abs(p?.shortValue ?? 0) >= 0.005
  // Net worth at market prices; p.netWorth (the sell-everything value) is shown under it.
  const worth = marketWorth(p)
  // Under both cards: what happened in the last 24 hours (price moves and today's trades), not since
  // the account started. Worked out on the server, which has the price and trade history.
  const today = usePoll(() => (username ? api.userToday(username) : Promise.resolve(null)), 15000, [username, p?.aura], { keepPrevious: true }).data
  const best = holdings.length ? holdings.reduce((a, b) => (b.pct > a.pct ? b : a)) : null
  const worst = holdings.length ? holdings.reduce((a, b) => (b.pct < a.pct ? b : a)) : null
  const lowAura = p && p.aura < LOW_AURA

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* 1. Your holdings */}
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
            {own ? 'Your holdings' : displayName || `@${username}`}
            {isBot && <IconRobot size={24} className="text-ink-400" aria-label="bot" />}
            {!own && username && <TraderWatchStar username={username} size={22} />}
          </h1>
          <RankBadge rank={rankFor(rankStats)} />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-3 text-sm text-ink-400">
          {p ? `${holdings.length} ${holdings.length === 1 ? 'meme' : 'memes'}${own || displayName ? ` · @${username}` : ''}` : 'Loading…'}
          {action}
        </p>
        {bio && <p className="mt-2 max-w-2xl text-sm text-ink-300">{bio}</p>}
      </header>

      {/* 2. Liquid aura  ·  3. Holdings value  ·  Net worth */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <BigStat
          label={
            <>
              <IconSparkles size={14} className="inline -mt-0.5" /> Liquid aura
            </>
          }
          hint="Ready to spend"
          loading={!p}
        >
          <div className={`num text-4xl font-semibold tracking-tight sm:text-5xl lg:text-3xl xl:text-4xl ${lowAura ? 'text-down' : 'text-aura'}`}>
            {p && fmtAura(p.aura)}
          </div>
          {lowAura && <Quip className="mt-1 block text-sm">{lowAuraQuip}</Quip>}
          {p && p.netWorth > 0 && (
            <div className="mt-3 border-t border-ink-800 pt-3 text-xs text-ink-400">
              Cash is <span className="num font-medium text-ink-100">{((p.aura / p.netWorth) * 100).toFixed(1)}%</span> of {own ? 'your' : 'their'} net worth
            </div>
          )}
        </BigStat>

        <BigStat
          label={
            <>
              <IconBriefcase size={14} className="inline -mt-0.5" /> Holdings if sold
            </>
          }
          hint={holdings.length ? 'At today’s sell prices' : 'Nothing held yet'}
          loading={!p}
        >
          <div className="num text-4xl font-semibold tracking-tight sm:text-5xl lg:text-3xl xl:text-4xl">{p && fmtAura(p.holdingsValue)}</div>
          {totalCost > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span className={`num font-medium ${textFor(today?.holdings.abs)}`} title="Change in the last 24 hours">{fmtSigned(today?.holdings.abs ?? 0)}</span>
              <Change pct={today?.holdings.pct ?? 0} chip />
              <span className="text-ink-400">today</span>
              <Quip className="text-sm">{pnlQuip(today?.holdings.pct ?? 0)}</Quip>
            </div>
          )}
        </BigStat>

        {/* Net worth: the headline number, so it gets its own highlighted card. */}
        <BigStat
          highlight
          className="md:col-span-2 lg:col-span-1"
          label={
            <>
              <IconTrophy size={14} className="inline -mt-0.5" /> Net worth
            </>
          }
          hint="At market prices"
          loading={!p}
        >
          {/* Same size and line count as Holdings if sold, so this card doesn't make the row taller. */}
          <div className="num text-4xl font-bold tracking-tight text-aura sm:text-5xl lg:text-3xl xl:text-4xl">{p && fmtAura(worth)}</div>
          {p && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm" title="Change in the last 24 hours">
              <span className={`num font-medium ${textFor(today?.worth.abs)}`}>{fmtSigned(today?.worth.abs ?? 0)}</span>
              <Change pct={today?.worth.pct ?? 0} chip />
              <span className="text-ink-400">today</span>
            </div>
          )}
          {p && (
            <div
              className="mt-1 truncate text-xs text-ink-400"
              title={`${fmtAura(p.aura)} liquid + ${fmtAura(p.holdingsValue)} holdings if sold${hasShorts ? ` + ${fmtAura(p.shortValue)} from closing shorts` : ''} = ${fmtAura(p.netWorth)}`}
            >
              {own ? 'You’d have' : 'They’d have'} <span className="num font-medium text-ink-100">{fmtAura(p.netWorth)}</span> if everything sold
            </div>
          )}
        </BigStat>
      </div>

      {/* Net worth over time */}
      <NetWorthChart username={username} />

      {/* 4. Diversity line */}
      {p && holdings.length > 0 && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-400">
            <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-wider">
              <IconChartBar size={14} /> Diversity
            </span>
            {best && worst && best !== worst && (
              <span>
                Best <StockNameWithStar symbol={best.symbol} className="font-medium text-ink-100"><span>{best.symbol}</span></StockNameWithStar> <Change pct={best.pct} className="text-xs" /> · Worst{' '}
                <StockNameWithStar symbol={worst.symbol} className="font-medium text-ink-100"><span>{worst.symbol}</span></StockNameWithStar> <Change pct={worst.pct} className="text-xs" />
              </span>
            )}
          </div>
          <DiversityLine holdings={holdings} />
        </Card>
      )}

      {/* Meme Age add-on */}
      {p && <MemeAgeCard refreshKey={p.aura} username={own ? undefined : username} />}

      {/* 5. Your bought stocks */}
      <section>
        <SectionTitle
          aside={
            holdings.length > 1 && (
              <div className="-mr-4 flex max-w-[70vw] items-center gap-1 overflow-x-auto pr-4 [scrollbar-width:none] sm:mr-0 sm:max-w-none sm:rounded-full sm:bg-ink-900 sm:p-1 sm:pr-1 sm:ring-1 sm:ring-ink-700">
                <IconArrowsSort size={14} className="ml-2 shrink-0 text-ink-400" aria-hidden />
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
            )
          }
        >
          {own ? 'Your stocks' : 'Stocks'}
        </SectionTitle>

        {!p ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-44 rounded-card" />
            ))}
          </div>
        ) : holdings.length === 0 ? (
          <Card className="px-6 py-16 text-center">
            <IconPackage size={44} stroke={1.5} className="mx-auto text-ink-400" />
            <p className="mt-3 font-medium">{own ? 'You don’t own any shares yet' : `@${username} doesn’t own any shares`}</p>
            {own && (
              <>
                <p className="mt-1 text-sm text-ink-400">Explore the market to find a meme you’d like to buy.</p>
                <Quip className="mt-2 block text-sm">{EMPTY.holdings}</Quip>
                <a href={href.market} className="mt-5 inline-block">
                  <Button>Browse the market</Button>
                </a>
              </>
            )}
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {holdings.map((h) => (
              <HoldingCard key={h.symbol} h={h} points={histories?.[h.symbol]} bagholder={worst && worst.pct < 0 && h.symbol === worst.symbol && holdings.length > 1} />
            ))}
          </div>
        )}
      </section>

      {/* Memes this trader put on the platform */}
      {p?.listed?.length > 0 && (
        <section>
          <SectionTitle
            aside={
              <span className="text-sm text-ink-400">
                <IconRocket size={14} className="inline -mt-0.5" /> {p.listed.length} {p.listed.length === 1 ? 'meme' : 'memes'}
              </span>
            }
          >
            {own ? 'Memes you listed' : 'Memes listed'}
          </SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {registerStockIcons(p.listed).map((m) => (
              <ListedCard key={m.symbol} m={m} />
            ))}
          </div>
        </section>
      )}

      {own && p?.shorts && <ShortPositions positions={p.shorts} />}
      {!own && p?.openShorts?.length > 0 && <ShortPositions positions={p.openShorts} readOnly />}

      {/* 6. Badges */}
      {own && (
        <section>
          <SectionTitle
            aside={
              achievements && (
                <span className="text-sm text-ink-400">
                  <IconAward size={14} className="inline -mt-0.5" /> {achievements.filter((a) => a.unlocked).length}/{achievements.length} unlocked
                </span>
              )
            }
          >
            Badges
          </SectionTitle>
          <AchievementGrid items={achievements} />
        </section>
      )}

      {/* Recent trades */}
      <section>
        <SectionTitle>Recent trades</SectionTitle>
        <Card className="divide-y divide-ink-800">
          {!trades ? (
            <div className="p-4">
              <Skeleton className="h-10" />
            </div>
          ) : trades.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-ink-400">
              {own ? 'You haven’t bought or sold any shares yet.' : `@${username} hasn’t traded yet.`}
            </p>
          ) : (
            trades.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                <MemeAvatar symbol={t.symbol} size="sm" />
                <div className="min-w-0 flex-1 text-sm">
                  <span className={t.side === 'buy' ? 'text-up' : 'text-down'}>{t.side === 'buy' ? 'Bought' : 'Sold'}</span>{' '}
                  <span className="num">{fmtShares(t.shares)}</span>{' '}
                  <StockNameWithStar symbol={t.symbol}>
                    <a href={href.stock(t.symbol)} className="font-medium hover:underline">{t.symbol}</a>
                  </StockNameWithStar>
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
      </section>

      {children}
    </div>
  )
}

function BigStat({ label, hint, loading, highlight = false, className = '', children }) {
  return (
    <Card
      className={`relative overflow-hidden p-5 sm:p-6 ${
        highlight ? '!ring-2 !ring-accent/60 bg-gradient-to-br from-accent-soft/60 to-ink-900/80 shadow-[0_0_40px_-12px] shadow-accent/40' : ''
      } ${className}`}
    >
      <div className="relative">
        <div className="flex items-baseline justify-between gap-3">
          <span className="whitespace-nowrap font-mono text-[11px] uppercase tracking-wider text-ink-400">{label}</span>
          <span className="hidden truncate text-xs text-ink-400 sm:inline">{hint}</span>
        </div>
        <div className="mt-3">{loading ? <Skeleton className="h-12 w-52" /> : children}</div>
      </div>
    </Card>
  )
}

function HoldingCard({ h, points, bagholder }) {
  const up = h.profit > 0
  const down = h.profit < 0
  return (
    <div
      className={`group relative block h-full overflow-hidden rounded-card bg-ink-900 p-4 ring-1 transition hover:-translate-y-0.5 ${
        up ? 'ring-up/25 hover:ring-up/50' : down ? 'ring-down/25 hover:ring-down/50' : 'ring-ink-700 hover:ring-ink-600'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <MemeAvatar symbol={h.symbol} size="md" />
          <div className="min-w-0">
            <StockNameWithStar symbol={h.symbol} className="font-medium">
              <a href={href.stock(h.symbol)} className="min-w-0 truncate after:absolute after:inset-0 group-hover:underline">{h.name}</a>
            </StockNameWithStar>
            <div className="text-xs text-ink-400">
              {h.symbol} · <span className="num">{fmtShares(h.shares)}</span> shares
            </div>
          </div>
        </div>
        {h.day != null && <Change pct={h.day} chip />}
      </div>
      {bagholder && (
        <span className="relative mt-2 inline-block">
          <MemeTag size="xs" icon={IconShoppingBag} title="Your worst holding">
            Bagholder of the Month
          </MemeTag>
        </span>
      )}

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
    </div>
  )
}

function ListedCard({ m }) {
  return (
    <div
      className="group relative block h-full overflow-hidden rounded-card bg-ink-900 p-4 ring-1 ring-ink-700 transition hover:ring-ink-600"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <MemeAvatar symbol={m.symbol} size="md" />
          <div className="min-w-0">
            <StockNameWithStar symbol={m.symbol} className="font-medium">
              <a href={href.stock(m.symbol)} className="min-w-0 truncate after:absolute after:inset-0 group-hover:underline">{m.name}</a>
            </StockNameWithStar>
            <div className="text-xs text-ink-400">
              {m.symbol} · listed {timeAgo(m.listedAt)}
            </div>
          </div>
        </div>
        {m.removed ? (
          <MemeTag size="xs" title="Taken down after reports">
            Removed
          </MemeTag>
        ) : (
          <Change pct={m.changeSinceListing} chip />
        )}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-ink-800 pt-3 text-xs">
        <Mini label="Listed at" value={fmtPrice(m.listingPrice)} />
        <Mini label="Price" value={fmtPrice(m.price)} />
        <Mini label="Market cap" value={fmtCompact(m.marketCap)} />
      </div>
      <div className="mt-2 text-xs text-ink-400">
        <IconUsers size={12} className="inline -mt-0.5" /> {m.holders} {m.holders === 1 ? 'holder' : 'holders'}
      </div>
    </div>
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
