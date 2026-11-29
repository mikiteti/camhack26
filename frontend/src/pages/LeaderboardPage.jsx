import { StockNameWithStar, TraderWatchStar } from '../components/WatchlistStar.jsx'
// Leaderboard: every trader ranked by a metric you pick (net worth, 24h / 7d gains, return,
// trades, volume, best pick). Simulated traders are hidden unless you switch them on.
// The Watchlist switch narrows it to the traders you starred, players and bots alike.
import { IconArrowDown, IconArrowUp, IconRobot, IconSearch, IconStar, IconStarFilled, IconTrophy, IconX } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtCompact, fmtPct, fmtSigned } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { Button, Card, Change, ErrorNote, MemeAvatar, Skeleton, textFor } from '../components/ui.jsx'
import { noAutofill } from '../lib/autofill.js'

const SORTS = [
  { id: 'netWorth', label: 'Net worth' },
  { id: 'change24h', label: '24h gain' },
  { id: 'change7d', label: '7d gain' },
  { id: 'returnPct', label: 'All-time return' },
  { id: 'trades', label: 'Most trades' },
  { id: 'volume', label: 'Volume' },
  { id: 'bestPick', label: 'Best pick' },
]
const PAGE = 50
const MAX = 200

function useStoredState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const v = localStorage.getItem(key)
      return v === null ? initial : JSON.parse(v)
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // private mode etc.
    }
  }, [key, value])
  return [value, setValue]
}

export function LeaderboardPage() {
  const { user, openAuth, traderWatchlist } = useStore()
  const [sort, setSort] = useStoredState('lb.sort', 'netWorth')
  const [watching, setWatching] = useStoredState('lb.watching', false)
  const [asc, setAsc] = useState(false)
  const [bots, setBots] = useStoredState('lb.bots', false)
  const [limit, setLimit] = useState(PAGE)
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('') // what's actually searched, a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim())
      setLimit(PAGE)
    }, 250)
    return () => clearTimeout(t)
  }, [search])

  const params = `sort=${sort}&order=${asc ? 'asc' : 'desc'}&bots=${bots ? 1 : 0}&limit=${limit}${watching ? '&watching=1' : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`
  // In the watchlist view, starring or unstarring someone reloads it, and an unstarred trader
  // leaves the table straight away.
  const watchKey = watching ? [...traderWatchlist].sort().join(',') : ''
  const lb = usePoll(() => api.leaderboard(params), 30000, [params, user?.id, watchKey], { keepPrevious: true })
  const listed = lb.data?.leaderboard
  const rows = listed && lb.data.watching ? listed.filter((u) => traderWatchlist.has(u.username.toLowerCase())) : listed
  const me = lb.data?.me

  const pickSort = (id) => {
    if (id === sort) setAsc((a) => !a)
    else {
      setSort(id)
      setAsc(false)
    }
    setLimit(PAGE)
  }
  const sortProps = { sort, asc, onSort: pickSort }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <IconTrophy size={26} className="text-aura" /> Leaderboard
          </h1>
          <p className="mt-1 text-sm text-ink-300">
            Who has the most aura, and who is gaining it fastest. New traders start with Â10,000.
          </p>
        </div>
        <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-ink-300">
          <IconRobot size={16} />
          Show bots
          <button
            role="switch"
            aria-checked={bots}
            onClick={() => {
              setBots(!bots)
              setLimit(PAGE)
            }}
            className={`relative h-5 w-9 cursor-pointer rounded-full ring-1 transition ${bots ? 'bg-accent ring-accent' : 'bg-ink-800 ring-ink-600'}`}
          >
            <span
              className={`absolute top-0.5 size-4 rounded-full transition-all ${bots ? 'left-[18px] bg-ink-950' : 'left-0.5 bg-ink-400'}`}
            />
          </button>
        </label>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {SORTS.map((s) => (
            <button
              key={s.id}
              onClick={() => pickSort(s.id)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 py-1.5 text-sm transition ${
                sort === s.id ? 'bg-accent text-ink-950 font-medium' : 'bg-ink-900 text-ink-300 ring-1 ring-ink-700 hover:text-ink-100'
              }`}
            >
              {s.label}
              {sort === s.id && (asc ? <IconArrowUp size={13} /> : <IconArrowDown size={13} />)}
            </button>
          ))}
          {/* Like the Watchlist tab on the market list: the last pill in the row. */}
          <button
            type="button"
            aria-pressed={watching}
            onClick={() => {
              setWatching(!watching)
              setLimit(PAGE)
            }}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition ${
              watching ? 'bg-accent text-ink-950 font-medium' : 'bg-ink-900 text-ink-300 ring-1 ring-ink-700 hover:text-ink-100'
            }`}
          >
            <IconStarFilled size={14} />
            Watchlist
          </button>
        </div>
        <div className="relative sm:w-64 sm:shrink-0">
          <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            {...noAutofill}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search traders by name"
            aria-label="Search traders by name"
            className="w-full rounded-full bg-ink-800 py-2 pl-9 pr-9 text-sm ring-1 ring-ink-700 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-ink-400 hover:text-ink-100"
            >
              <IconX size={15} />
            </button>
          )}
        </div>
      </div>

      {me && !q && !watching && <MyRank me={me} sort={sort} total={lb.data.total} />}

      {lb.error && !rows && <ErrorNote>Couldn’t load the leaderboard: {lb.error.message}</ErrorNote>}

      <Card className="overflow-hidden">
        <div className={`overflow-x-auto transition-opacity ${lb.stale ? 'opacity-60' : ''}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="font-mono text-[10px] uppercase tracking-wider text-ink-400">
                <th className="w-12 py-3 pl-4 pr-2 text-left font-medium sm:pl-5">#</th>
                <th className="py-3 pr-3 text-left font-medium">Trader</th>
                <Th id="netWorth" {...sortProps}>Net worth</Th>
                <Th id="change24h" {...sortProps}>24h</Th>
                <Th id="change7d" {...sortProps} className="hidden md:table-cell">7d</Th>
                <Th id="returnPct" {...sortProps} className="hidden sm:table-cell">Return</Th>
                <Th id="trades" {...sortProps} className="hidden lg:table-cell">Trades</Th>
                <Th id="volume" {...sortProps} className="hidden lg:table-cell">Volume</Th>
                <Th id="bestPick" {...sortProps} className="hidden md:table-cell pr-4 sm:pr-5">Best pick</Th>
              </tr>
            </thead>
            <tbody>
              {!rows
                ? Array.from({ length: 8 }, (_, i) => (
                    <tr key={i} className="border-t border-ink-800">
                      <td colSpan={9} className="px-5 py-3">
                        <Skeleton className="h-8" />
                      </td>
                    </tr>
                  ))
                : rows.map((u) => <Row key={u.username} u={u} sort={sort} />)}
              {rows && rows.length === 0 && (
                <tr className="border-t border-ink-800">
                  <td colSpan={9} className="px-5 py-10 text-center text-ink-400">
                    {watching && !user ? (
                      <>
                        <button onClick={() => openAuth('login')} className="cursor-pointer font-medium text-accent hover:underline">
                          Log in
                        </button>{' '}
                        to keep a watchlist of traders.
                      </>
                    ) : watching && q ? (
                      <>No one on your watchlist matches “{q}”.</>
                    ) : watching ? (
                      <>Select the <IconStar size={14} className="inline -mt-0.5" /> next to a trader to add them to your watchlist. Bots count too.</>
                    ) : q
                      ? <>No traders match “{q}”.{!bots && ' Switch on bots to search them too.'}</>
                      : <>No traders yet. {!bots && 'Switch on bots to see the simulated market.'}</>}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {rows && (
          <div className="flex items-center justify-between gap-3 border-t border-ink-800 px-4 py-3 text-xs text-ink-400 sm:px-5">
            <span>
              {lb.data.watching
                ? <>Showing {rows.length} {rows.length === 1 ? 'trader' : 'traders'} on your watchlist{q ? ` matching “${q}”` : ''}</>
                : <>Showing {rows.length} of {lb.data.total} {q ? `traders matching “${q}”` : 'traders'}{lb.data.bots ? ' (bots included)' : ''}</>}
            </span>
            {rows.length < lb.data.total && limit < MAX && (
              <Button variant="secondary" className="px-4 py-1.5 text-xs" onClick={() => setLimit((l) => Math.min(l + PAGE, MAX))}>
                Show more
              </Button>
            )}
          </div>
        )}
      </Card>
    </div>
  )
}

function Th({ id, sort, asc, onSort, className = '', children }) {
  const active = sort === id
  return (
    <th className={`py-3 pr-3 text-right font-medium ${className}`}>
      <button
        onClick={() => onSort(id)}
        className={`inline-flex cursor-pointer items-center gap-0.5 uppercase tracking-wider transition ${
          active ? 'text-accent' : 'hover:text-ink-100'
        }`}
      >
        {children}
        {active && (asc ? <IconArrowUp size={11} /> : <IconArrowDown size={11} />)}
      </button>
    </th>
  )
}

const medal = ['text-[#e8c66a]', 'text-[#c8d3cf]', 'text-[#d39a6a]']

function Row({ u, sort }) {
  const hl = (id) => (sort === id ? 'bg-accent-soft/40' : '')
  return (
    <tr className={`border-t border-ink-800 transition hover:bg-ink-800/40 ${u.isMe ? 'bg-accent-soft' : ''}`}>
      <td className={`num py-3 pl-4 pr-2 font-semibold sm:pl-5 ${medal[u.rank - 1] ?? 'text-ink-400'}`}>{u.rank}</td>
      <td className="py-3 pr-3">
        <Trader u={u} />
      </td>
      <td className={`num py-3 pr-3 text-right text-aura ${hl('netWorth')}`}>{fmtAura(u.netWorth)}</td>
      <td className={`py-3 pr-3 text-right ${hl('change24h')}`}>
        <Gain abs={u.change24h} pct={u.change24hPct} />
      </td>
      <td className={`hidden py-3 pr-3 text-right md:table-cell ${hl('change7d')}`}>
        <Gain abs={u.change7d} pct={u.change7dPct} />
      </td>
      <td className={`hidden py-3 pr-3 text-right sm:table-cell ${hl('returnPct')}`}>
        <Change pct={u.returnPct} chip />
      </td>
      <td className={`num hidden py-3 pr-3 text-right text-ink-300 lg:table-cell ${hl('trades')}`}>{u.trades.toLocaleString('en-GB')}</td>
      <td className={`num hidden py-3 pr-3 text-right text-ink-300 lg:table-cell ${hl('volume')}`}>{fmtCompact(u.volume)}</td>
      <td className={`hidden py-3 pr-4 text-right sm:pr-5 md:table-cell ${hl('bestPick')}`}>
        <BestPick pick={u.bestPick} />
      </td>
    </tr>
  )
}

function Trader({ u }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-800 text-xs font-semibold uppercase ring-1 ring-ink-600">
        {u.username[0]}
      </span>
      <a href={href.user(u.username)} className="truncate font-medium hover:text-accent hover:underline">
        @{u.username}
      </a>
      {u.isMe && <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-ink-950">YOU</span>}
      {u.isBot && <IconRobot size={14} className="shrink-0 text-ink-400" aria-label="bot" />}
      {!u.isMe && <TraderWatchStar username={u.username} />}
    </span>
  )
}

function Gain({ abs, pct }) {
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span className={`num ${textFor(abs)}`}>{fmtSigned(abs, fmtCompact)}</span>
      <span className="num text-[11px] text-ink-400">{fmtPct(pct)}</span>
    </span>
  )
}

function BestPick({ pick }) {
  if (!pick) return <span className="text-ink-400">–</span>
  return (
    <span className="relative inline-flex items-center gap-2">
      <MemeAvatar symbol={pick.symbol} size="sm" />
      <span className="flex flex-col items-start leading-tight">
        <StockNameWithStar symbol={pick.symbol} className="font-mono text-xs">
          <a href={href.stock(pick.symbol)} className="after:absolute after:inset-0 hover:underline">{pick.symbol}</a>
        </StockNameWithStar>
        <span className={`num text-[11px] ${textFor(pick.gainPct)}`}>{fmtPct(pick.gainPct)}</span>
      </span>
    </span>
  )
}

function MyRank({ me, sort, total }) {
  const label = SORTS.find((s) => s.id === sort)?.label.toLowerCase()
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="flex items-center gap-4">
        <div className="num text-3xl font-semibold text-aura">#{me.rank}</div>
        <div className="text-sm text-ink-300">
          You’re <span className="font-medium text-ink-100">#{me.rank}</span> of {total.toLocaleString('en-GB')} by {label}
        </div>
      </div>
      <div className="flex gap-6 text-sm">
        <Mini label="Net worth"><span className="text-aura">{fmtAura(me.netWorth)}</span></Mini>
        <Mini label="24h"><span className={textFor(me.change24h)}>{fmtSigned(me.change24h, fmtCompact)}</span></Mini>
        <Mini label="Return"><Change pct={me.returnPct} /></Mini>
      </div>
    </Card>
  )
}

function Mini({ label, children }) {
  return (
    <div>
      <div className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{label}</div>
      <div className="num mt-0.5 font-medium">{children}</div>
    </div>
  )
}
