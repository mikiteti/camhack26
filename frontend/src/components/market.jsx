// Components for the market (home) page: #7 tape + stats, #8 featured, #6 movers, #3 list.
import { IconCaretDownFilled, IconNews, IconSearch, IconCaretUpFilled, IconFlame, IconStar, IconStarFilled, IconTrendingDown, IconTrendingUp } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api, cachedHistory } from '../lib/api.js'
import { fmtCompact, fmtPrice } from '../lib/format.js'
import { href, useFlash, usePoll } from '../lib/hooks.js'
import { headlines } from '../lib/fun.js'
import { useStore } from '../lib/store.jsx'
import { Sparkline, withNow } from './charts.jsx'
import { Card, Change, MemeAvatar, MemeIcon, SectionTitle, Skeleton } from './ui.jsx'

// ---------- #7 Ticker tape ----------
export function TickerTape({ stocks }) {
  if (!stocks?.length) return <div className="h-10 border-b border-ink-800" />

  // Fake breaking-news headlines (from real moves) spread evenly between the prices.
  const news = headlines(stocks)
  const gap = Math.max(3, Math.floor(stocks.length / Math.max(1, news.length)))
  const sequence = []
  stocks.forEach((s, i) => {
    sequence.push({ type: 'stock', s })
    const n = news[Math.floor(i / gap)]
    if ((i + 1) % gap === 0 && n) sequence.push({ type: 'news', n })
  })
  const items = [...sequence, ...sequence] // doubled so the loop is seamless
  const seconds = Math.max(80, stocks.length * 10 + news.length * 20)

  return (
    <div className="group relative overflow-hidden border-b border-ink-800 bg-ink-900/60">
      <div className="flex w-max animate-tape group-hover:[animation-play-state:paused]" style={{ animationDuration: `${seconds}s` }}>
        {items.map((item, i) =>
          item.type === 'news' ? (
            <a
              key={`${item.n.id}-${i}`}
              href={item.n.symbol ? href.stock(item.n.symbol) : undefined}
              className="flex items-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap hover:bg-ink-800/60"
            >
              <span className="inline-flex items-center gap-1 rounded bg-meme-violet px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-ink-950">
                <IconNews size={11} /> NEWS
              </span>
              <span className="meme-text font-medium">{item.n.text}</span>
            </a>
          ) : (
            <a
              key={`${item.s.symbol}-${i}`}
              href={href.stock(item.s.symbol)}
              className="flex items-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap hover:bg-ink-800/60"
            >
              <MemeIcon symbol={item.s.symbol} size={15} className="text-ink-300" />
              <span className="font-semibold">{item.s.symbol}</span>
              <span className="num text-ink-300">{fmtPrice(item.s.price)}</span>
              <Change pct={item.s.changePercent24h} className="text-xs" />
            </a>
          ),
        )}
      </div>
    </div>
  )
}

// ---------- #7 Market stats strip ----------
export function StatsStrip({ stocks }) {
  const total = stocks?.reduce((sum, s) => sum + s.marketCap, 0) ?? 0
  const sorted = stocks ? [...stocks].sort((a, b) => Math.abs(b.changePercent24h) - Math.abs(a.changePercent24h)) : []
  const biggest = sorted[0]
  const up = stocks?.filter((s) => s.changePercent24h > 0).length ?? 0
  const down = stocks?.filter((s) => s.changePercent24h < 0).length ?? 0

  const stats = [
    { label: 'Total market cap', value: <span className="num">{fmtCompact(total)}</span> },
    {
      label: 'Biggest mover',
      value: biggest ? (
        <a href={href.stock(biggest.symbol)} className="flex items-baseline gap-2 hover:underline">
          {biggest.symbol} <Change pct={biggest.changePercent24h} className="text-sm" />
        </a>
      ) : (
        '—'
      ),
    },
    {
      label: 'Up and down over 24h',
      value: (
        <span className="num">
          <span className="inline-flex items-center text-up">{up}<IconCaretUpFilled size={14} /></span> <span className="text-ink-400">/</span>{' '}
          <span className="inline-flex items-center text-down">{down}<IconCaretDownFilled size={14} /></span>
        </span>
      ),
    },
    { label: 'Memes listed', value: <span className="num">{stocks?.length ?? '—'}</span> },
  ]

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-card bg-ink-700 ring-1 ring-ink-700 md:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="bg-ink-900 px-5 py-4">
          <div className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{s.label}</div>
          <div className="mt-1.5 text-lg font-semibold tracking-tight">{stocks ? s.value : <Skeleton className="h-6 w-20" />}</div>
        </div>
      ))}
    </div>
  )
}

// ---------- #8 Featured: meme of the day + carousel ----------
export function MemeOfTheDay({ stock, points }) {
  if (!stock) return <Skeleton className="h-64 rounded-card" />
  const sinceListing = ((stock.price - stock.startingPrice) / stock.startingPrice) * 100
  return (
    <a
      href={href.stock(stock.symbol)}
      className="group relative block overflow-hidden rounded-card bg-ink-900 ring-1 ring-ink-700 transition hover:ring-ink-600"
    >
      <div className="absolute inset-0 grid-bg opacity-60" />
      <div
        aria-hidden
        className="absolute -right-4 top-4 select-none text-[220px] font-semibold leading-none opacity-[0.08] transition group-hover:scale-105 group-hover:opacity-[0.12]"
      >
        Â
      </div>
      <div className="relative flex h-full flex-col justify-between gap-8 p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-signal/15 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-signal ring-1 ring-signal/35">
            <IconFlame size={13} stroke={2.2} /> Meme of the day
          </span>
          <Change pct={stock.changePercent24h} chip />
        </div>
        <div className="flex items-end justify-between gap-6">
          <div className="flex items-center gap-4">
            <MemeAvatar symbol={stock.symbol} size="xl" />
            <div>
              <div className="text-sm font-medium text-ink-400">{stock.symbol}</div>
              <div className="text-2xl font-semibold tracking-tight sm:text-3xl">{stock.name}</div>
              <p className="mt-1 max-w-sm text-sm text-ink-300">{stock.description}</p>
            </div>
          </div>
        </div>
        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="num text-4xl font-semibold tracking-tight">{fmtPrice(stock.price)}</div>
            <div className="mt-1 text-xs text-ink-400">
              <Change pct={sinceListing} className="text-xs" /> since listing
            </div>
          </div>
          <Sparkline points={points} className="h-16 w-40 sm:w-56" />
        </div>
      </div>
    </a>
  )
}


const CAROUSEL_SIZE = 12

export function FeaturedCarousel({ stocks }) {
  const featured = stocks
    ? [...stocks].sort((a, b) => Math.abs(b.changePercent24h) - Math.abs(a.changePercent24h) || b.price - a.price).slice(0, CAROUSEL_SIZE)
    : null
  const histories = useHistories(featured?.map((s) => s.symbol) ?? [])
  if (!stocks) {
    return (
      <div className="flex gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-40 w-56 shrink-0 rounded-card" />
        ))}
      </div>
    )
  }
  return (
    // Full-bleed scroller: it reaches both edges of the window, while --inset lines the first card
    // up with the page content. pt-2/-mt-2 leaves room so the hover lift isn't clipped.
    <div className="-mt-2 mx-[calc(-1*var(--inset))] flex snap-x gap-3 overflow-x-auto px-[var(--inset)] pb-2 pt-2 [--inset:1rem] [scroll-padding-inline:var(--inset)] [scrollbar-width:none] sm:[--inset:max(1.5rem,calc((100vw_-_72rem)/2_+_1.5rem))]">
      {featured.map((s) => {
        // Every card the same colour; only the meme's picture and the change chip differ.
        return (
          <a
            key={s.symbol}
            href={href.stock(s.symbol)}
            className="group relative w-56 shrink-0 snap-start overflow-hidden rounded-card bg-ink-900 p-4 ring-1 ring-ink-700 transition hover:-translate-y-0.5 hover:ring-accent/50"
          >
            <div className="flex items-center justify-between">
              <MemeAvatar symbol={s.symbol} size="md" />
              <Change pct={s.changePercent24h} chip />
            </div>
            <div className="mt-4 truncate text-sm font-semibold">{s.name}</div>
            <div className="text-xs text-ink-400">{s.symbol}</div>
            <div className="mt-3 flex items-end justify-between">
              <span className="num text-lg font-semibold">{fmtPrice(s.price)}</span>
              <Sparkline points={withNow(histories?.[s.symbol], s.price)} className="h-8 w-20" />
            </div>
          </a>
        )
      })}
    </div>
  )
}

// ---------- #6 Top movers ----------
function MoversColumn({ stocks, icon: Icon, title, subtitle, list, tone, empty }) {
  return (
    <Card className={`p-5 ${tone === 'up' ? 'bg-brand-deep/10' : 'bg-down-deep/20'}`}>
      <div className="flex items-baseline justify-between">
        <h3 className="flex items-center gap-2 font-semibold"><Icon size={18} className={tone === 'up' ? 'text-up' : 'text-down'} />{title}</h3>
        <span className="text-xs text-ink-400">{subtitle}</span>
      </div>
      <div className="mt-4 space-y-1">
        {!stocks
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)
          : list.length === 0
            ? <p className="meme-text py-6 text-center text-sm italic">{empty}</p>
            : list.map((s, i) => (
                <a
                  key={s.symbol}
                  href={href.stock(s.symbol)}
                  className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-ink-800/70"
                >
                  <span className="num w-4 text-xs text-ink-400">{i + 1}</span>
                  <MemeAvatar symbol={s.symbol} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{s.name}</div>
                    <div className="text-xs text-ink-400">{s.symbol}</div>
                  </div>
                  <div className="text-right">
                    <div className="num text-sm">{fmtPrice(s.price)}</div>
                    <Change pct={s.changePercent24h} className="text-xs" />
                  </div>
                </a>
              ))}
      </div>
    </Card>
  )
}

export function Movers({ stocks }) {
  const sorted = stocks ? [...stocks].sort((a, b) => b.changePercent24h - a.changePercent24h) : null
  const gainers = sorted?.filter((s) => s.changePercent24h > 0).slice(0, 3) ?? []
  const losers = sorted?.filter((s) => s.changePercent24h < 0).reverse().slice(0, 3) ?? []

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <MoversColumn stocks={stocks} icon={IconTrendingUp} title="Top gainers" subtitle="Past 24 hours" list={gainers} tone="up" empty="No meme prices rose in the past 24 hours." />
      <MoversColumn stocks={stocks} icon={IconTrendingDown} title="Top losers" subtitle="Past 24 hours" list={losers} tone="down" empty="No meme prices fell in the past 24 hours." />
    </div>
  )
}

// ---------- #3 Market list with sparklines ----------
// The watchlist belongs to the logged-in account (backend: /watchlist), so it follows you between
// devices and two people sharing a browser each keep their own.
const OLD_KEY = 'memex:hodl' // the browser-wide list from before watchlists were per account

function readOldList() {
  try {
    return JSON.parse(localStorage.getItem(OLD_KEY) || '[]')
  } catch {
    return []
  }
}

// -> [Set of starred symbols, toggle(symbol)]. Empty when logged out.
function useWatchlist(userId) {
  const [list, setList] = useState(() => new Set())

  useEffect(() => {
    setList(new Set())
    if (!userId) return
    let cancelled = false
    ;(async () => {
      try {
        let { symbols } = await api.watchlist()
        // One-time move: memes starred in this browser before go to the first account that logs in
        // with an empty watchlist. The browser copy is then cleared, so it can't leak into another account.
        const old = readOldList()
        if (old.length) {
          if (!symbols.length) {
            for (const sym of old) {
              try {
                ;({ symbols } = await api.watch(sym))
              } catch {
                // meme no longer listed; skip it
              }
            }
          }
          try {
            localStorage.removeItem(OLD_KEY)
          } catch {
            // storage unavailable
          }
        }
        if (!cancelled) setList(new Set(symbols))
      } catch {
        // couldn't load; stars just show empty
      }
    })()
    return () => {
      cancelled = true
    }
  }, [userId])

  // Star or unstar straight away, then save; undo if saving fails.
  const toggle = async (symbol) => {
    const adding = !list.has(symbol)
    const flip = (on) =>
      setList((prev) => {
        const next = new Set(prev)
        on ? next.add(symbol) : next.delete(symbol)
        return next
      })
    flip(adding)
    try {
      await (adding ? api.watch(symbol) : api.unwatch(symbol))
    } catch {
      flip(!adding)
    }
  }
  return [list, toggle]
}

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'cap', label: 'Market cap' },
  { id: 'gainers', label: 'Top gainers' },
  { id: 'losers', label: 'Top losers' },
  { id: 'cheap', label: 'Cheapest' },
  { id: 'hodl', label: 'Watchlist', icon: IconStarFilled },
]

// Price histories for just the given symbols (whatever is on screen), refreshed every 15 s.
// Goes through the shared cache, so overlapping sections don't double-fetch.
export function useHistories(symbols, range = '24h') {
  const key = symbols.join(',')
  const { data } = usePoll(
    async () => {
      if (!symbols.length) return {}
      const entries = await Promise.all(symbols.map(async (sym) => [sym, await cachedHistory(sym, range)]))
      return Object.fromEntries(entries)
    },
    15000,
    [key, range],
  )
  return data
}

function Row({ s, points, starred, onStar }) {
  const flash = useFlash(s.price)
  return (
    <tr className="group border-t border-ink-800 transition hover:bg-ink-800/40">
      <td className="w-10 py-3 pl-4 pr-1 sm:pl-5">
        <button
          onClick={() => onStar(s.symbol)}
          className={`grid cursor-pointer place-items-center transition ${starred ? 'text-accent' : 'text-ink-600 hover:text-ink-300'}`}
          aria-label={starred ? `Remove ${s.symbol} from watchlist` : `Add ${s.symbol} to watchlist`}
        >
          {starred ? <IconStarFilled size={18} /> : <IconStar size={18} />}
        </button>
      </td>
      <td className="w-full max-w-0 py-3 pr-3 sm:w-auto sm:max-w-none">
        <a href={href.stock(s.symbol)} className="flex items-center gap-3">
          <MemeAvatar symbol={s.symbol} size="md" />
          <div className="min-w-0">
            <div className="truncate font-medium group-hover:underline">{s.name}</div>
            <div className="text-xs text-ink-400">{s.symbol}</div>
          </div>
        </a>
      </td>
      <td className="py-3 pr-3 text-right">
        <span
          className={`num rounded-md px-1.5 py-0.5 ${flash === 'up' ? 'animate-flash-up' : flash === 'down' ? 'animate-flash-down' : ''}`}
        >
          {fmtPrice(s.price)}
        </span>
        <div className="mt-0.5 sm:hidden">
          <Change pct={s.changePercent24h} className="text-xs" />
        </div>
      </td>
      <td className="num hidden py-3 pr-3 text-right text-ink-300 lg:table-cell">{fmtCompact(s.marketCap)}</td>
      <td className="hidden py-3 pr-3 sm:table-cell">
        <div className="flex justify-center">
          <Sparkline points={withNow(points, s.price)} />
        </div>
      </td>
      <td className="hidden py-3 pr-3 text-right sm:table-cell">
        <Change pct={s.changePercent24h} chip />
      </td>
      <td className="hidden py-3 pr-5 text-right md:table-cell">
        <a
          href={href.stock(s.symbol)}
          className="inline-flex rounded-full bg-ink-800 px-3.5 py-1.5 text-xs font-semibold ring-1 ring-ink-600 transition hover:bg-accent hover:text-ink-950 hover:ring-accent"
        >
          Trade
        </a>
      </td>
    </tr>
  )
}

const PAGE_SIZE = 15

export function MarketList({ stocks }) {
  const [tab, setTab] = useState('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const { user, openAuth } = useStore()
  const [hodl, toggleWatch] = useWatchlist(user?.id)
  // Logged out: a star asks you to log in, since the watchlist is saved to your account.
  const toggleStar = (symbol) => (user ? toggleWatch(symbol) : openAuth('login'))

  let rows = stocks ? [...stocks] : []
  if (tab === 'gainers') rows = rows.sort((a, b) => b.changePercent24h - a.changePercent24h)
  if (tab === 'losers') rows = rows.sort((a, b) => a.changePercent24h - b.changePercent24h)
  if (tab === 'cheap') rows = rows.sort((a, b) => a.price - b.price)
  if (tab === 'cap') rows = rows.sort((a, b) => b.marketCap - a.marketCap)
  if (tab === 'hodl') rows = rows.filter((s) => hodl.has(s.symbol))
  if (tab === 'all') rows = rows.sort((a, b) => a.symbol.localeCompare(b.symbol))
  const q = query.trim().toLowerCase()
  if (q) rows = rows.filter((s) => s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
  const total = rows.length
  rows = rows.slice(0, shown)
  const histories = useHistories(rows.map((s) => s.symbol))
  const changeTab = (id) => {
    setTab(id)
    setShown(PAGE_SIZE)
  }

  return (
    <section>
      <SectionTitle aside={stocks && <span className="text-sm text-ink-400">{stocks.length} listed</span>}>All memes</SectionTitle>
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [scrollbar-width:none]">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => changeTab(t.id)}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm transition ${
              tab === t.id ? 'bg-ink-100 font-medium text-ink-950' : 'bg-ink-800 text-ink-300 ring-1 ring-ink-700 hover:text-ink-100'
            }`}
          >
            {t.icon && <t.icon size={14} />}
            {t.label}
          </button>
        ))}
      </div>
      <label className="relative block sm:w-64">
        <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setShown(PAGE_SIZE)
          }}
          placeholder="Search memes"
          aria-label="Search memes"
          className="w-full rounded-full bg-ink-800 py-2 pl-9 pr-4 text-sm ring-1 ring-ink-700 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
        />
      </label>
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="font-mono text-[10px] uppercase tracking-wider text-ink-400">
              <th className="w-10 py-3 pl-4 sm:pl-5" />
              <th className="py-3 pr-3 text-left font-medium">Meme</th>
              <th className="py-3 pr-3 text-right font-medium">Price</th>
              <th className="hidden py-3 pr-3 text-right font-medium lg:table-cell">Market cap</th>
              <th className="hidden py-3 pr-3 text-center font-medium sm:table-cell">24h</th>
              <th className="hidden py-3 pr-3 text-right font-medium sm:table-cell">Change</th>
              <th className="hidden py-3 pr-5 md:table-cell" />
            </tr>
          </thead>
          <tbody>
            {!stocks &&
              [0, 1, 2, 3].map((i) => (
                <tr key={i} className="border-t border-ink-800">
                  <td colSpan={7} className="px-5 py-3">
                    <Skeleton className="h-10" />
                  </td>
                </tr>
              ))}
            {rows.map((s) => (
              <Row key={s.symbol} s={s} points={histories?.[s.symbol]} starred={hodl.has(s.symbol)} onStar={toggleStar} />
            ))}
            {stocks && rows.length === 0 && (
              <tr className="border-t border-ink-800">
                <td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-400">
                  {q ? (
                    <>No memes match “{query.trim()}”.</>
                  ) : tab === 'hodl' && !user ? (
                    <>
                      <button onClick={() => openAuth('login')} className="cursor-pointer font-medium text-accent hover:underline">
                        Log in
                      </button>{' '}
                      to keep your own watchlist.
                    </>
                  ) : tab === 'hodl' ? (
                    <>Select the <IconStar size={14} className="inline -mt-0.5" /> next to a meme to add it to your watchlist.</>
                  ) : (
                    <>No memes in this list.</>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {total > rows.length && (
          <div className="border-t border-ink-800 p-3 text-center">
            <button
              onClick={() => setShown((n) => n + PAGE_SIZE)}
              className="cursor-pointer rounded-full bg-ink-800 px-4 py-2 text-sm font-medium ring-1 ring-ink-600 transition hover:bg-ink-700"
            >
              Show more <span className="text-ink-400">({total - rows.length} left)</span>
            </button>
          </div>
        )}
      </Card>
    </section>
  )
}
