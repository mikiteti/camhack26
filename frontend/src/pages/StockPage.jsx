// Stock detail: #1 price header + hero line chart, #2 trade ticket, your position.
import { IconArrowLeft, IconGhost, IconLock, IconStar, IconStarFilled, IconTrashX } from '@tabler/icons-react'
import { useCallback, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtPrice, fmtShares, fmtSigned } from '../lib/format.js'
import { href, useFlash, usePoll } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { PriceChart, TimelapseButton, useTimelapse, withNow } from '../components/charts.jsx'
import { TradeTicket } from '../components/TradeTicket.jsx'
import { Card, Change, ErrorNote, MemeAvatar, Quip, Skeleton, textFor } from '../components/ui.jsx'
import { EMPTY, pnlQuip } from '../lib/fun.js'
import { registerStockIcons } from '../lib/memeArtwork.js'
import { ReportButton } from '../components/ReportButton.jsx'

const REASON_LABELS = { indecent: 'indecent', duplicate: 'a duplicate', mean: 'mean', not_meme: 'not a meme' }

const RANGES = [
  { id: '1h', label: '1H' },
  { id: '24h', label: '24H' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'all', label: 'ALL' },
]

export function StockPage({ symbol }) {
  const { portfolio, user, watchlist, toggleWatchlist, watchlistBusy } = useStore()
  const [range, setRange] = useState('24h')

  const stockPoll = usePoll(() => api.stock(symbol).then((d) => registerStockIcons([d.stock])[0]), 5000, [symbol])
  const historyPoll = usePoll(() => api.history(symbol, range).then((d) => d.points), 5000, [symbol, range])

  const stock = stockPoll.data
  const watched = watchlist.has(symbol)
  const watchLabel = watched ? `Remove ${symbol} from watchlist` : `Add ${symbol} to watchlist`
  // Timelapse: replay the whole history, then land on ALL. Any range button stops it.
  const loadAll = useCallback(
    () => api.history(symbol, 'all').then((d) => withNow(d.points, stockPoll.data?.price)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [symbol],
  )
  const timelapse = useTimelapse(loadAll, () => setRange('all'))
  const pickRange = (id) => {
    timelapse.stop()
    setRange(id)
  }
  const flash = useFlash(stock?.price)
  const holding = portfolio?.holdings.find((h) => h.symbol === symbol)

  if (stockPoll.error?.status === 404) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-24 text-center sm:px-6">
        <IconGhost size={64} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold">{symbol} isn't listed</h1>
        <p className="meme-text mt-1 italic">{EMPTY.notListed}</p>
        <a href={href.market} className="mt-4 inline-block text-accent hover:underline">
          <IconArrowLeft size={16} className="inline -mt-0.5" /> Back to the market
        </a>
      </div>
    )
  }

  const livePoints = historyPoll.data ? withNow(historyPoll.data, stock?.price) : null
  const points = timelapse.points ?? livePoints
  const rangeChange =
    points && points.length > 1 ? ((points.at(-1).price - points[0].price) / points[0].price) * 100 : 0
  const sinceListing = stock ? ((stock.price - stock.startingPrice) / stock.startingPrice) * 100 : 0

  const locked =
    stock?.creatorLocked && user && stock.creator === user.username

  const onTraded = () => {
    stockPoll.refresh()
    historyPoll.refresh()
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <a href={href.market} className="inline-flex items-center gap-1 text-sm text-ink-400 hover:text-ink-100">
        <IconArrowLeft size={15} /> Market
      </a>

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* left: header + chart + about */}
        <div className="min-w-0 space-y-6">
          {/* #1 Price header */}
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="flex items-center gap-4">
              <MemeAvatar symbol={symbol} size="lg" />
              <div>
                <div className="flex items-center gap-2 text-sm text-ink-400">
                  <span className="font-semibold text-ink-300">{symbol}</span>
                  {stock && sinceListing !== 0 && (
                    <span className="rounded-full bg-ink-800 px-2 py-0.5 text-xs ring-1 ring-ink-700">
                      <Change pct={sinceListing} className="text-xs" /> since listing
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                    {stock?.name ?? <Skeleton className="h-8 w-56" />}
                  </h1>
                  {stock && (
                    <button
                      type="button"
                      aria-label={watchLabel}
                      title={watchLabel}
                      disabled={watchlistBusy}
                      onClick={() => toggleWatchlist(symbol)}
                      className={`grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-ink-800 ring-1 ring-ink-700 transition hover:ring-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait ${watched ? 'text-accent' : 'text-ink-400 hover:text-ink-100'}`}
                    >
                      {watched ? <IconStarFilled size={20} /> : <IconStar size={20} />}
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="text-right">
              {stock ? (
                <>
                  <div
                    className={`num rounded-lg px-1 text-4xl font-semibold tracking-tight sm:text-5xl ${
                      flash === 'up' ? 'animate-flash-up' : flash === 'down' ? 'animate-flash-down' : ''
                    }`}
                  >
                    {fmtPrice(stock.price)}
                  </div>
                  <div className="mt-1 flex items-center justify-end gap-2 text-sm">
                    <span className={`num ${textFor(stock.change24h)}`}>{fmtSigned(stock.change24h, fmtPrice)}</span>
                    <Change pct={stock.changePercent24h} chip />
                    <span className="text-ink-400">24h</span>
                  </div>
                </>
              ) : (
                <Skeleton className="h-14 w-40" />
              )}
            </div>
          </div>

          {/* #1 Hero chart */}
          <Card className="p-4 sm:p-5">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="text-sm text-ink-400">
                {timelapse.playing ? (
                  <>
                    <Change pct={rangeChange} className="text-sm" /> since listing, timelapse
                  </>
                ) : points && points.length > 1 ? (
                  <>
                    <Change pct={rangeChange} className="text-sm" /> in {RANGES.find((r) => r.id === range).label}
                  </>
                ) : (
                  'No trades in this period'
                )}
              </div>
              <div className="flex rounded-full bg-ink-800 p-0.5 ring-1 ring-ink-700">
                {RANGES.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => pickRange(r.id)}
                    className={`num cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                      range === r.id && !timelapse.playing ? 'bg-ink-100 text-ink-950' : 'text-ink-400 hover:text-ink-100'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
                <TimelapseButton timelapse={timelapse} />
              </div>
            </div>
            {historyPoll.error ? (
              <ErrorNote>Couldn't load price history: {historyPoll.error.message}</ErrorNote>
            ) : points ? (
              <PriceChart points={points} range={range} endTime={timelapse.end} domain={timelapse.domain} color={timelapse.color} />
            ) : (
              <Skeleton className="h-80" />
            )}
          </Card>

          {/* About */}
          {stock && (
            <Card className="p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold">About {stock.name}</h2>
                <ReportButton stock={stock} onDelisted={onTraded} />
              </div>
              {stock.description && <p className="mt-2 text-ink-300">{stock.description}</p>}
              {stock.creator && (
                <p className="mt-2 text-sm text-ink-400">
                  Listed by{' '}
                  <a href={href.user(stock.creator)} className="text-ink-200 hover:underline">
                    @{stock.creator}
                  </a>
                </p>
              )}
              <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
                <Stat label="Market cap" value={fmtAura(stock.marketCap)} />
                <Stat label="Listing price" value={fmtPrice(stock.startingPrice)} />
                <Stat label="Short interest" value={`${fmtShares(stock.shortInterest ?? 0)} shares`} />
                <Stat label="Aura in pool" value={fmtAura(stock.auraInPool)} />
                <Stat label="Shares in pool" value={fmtShares(stock.sharesInPool)} />
                <Stat label="Trade fee" value="0.1%" />
              </dl>
            </Card>
          )}
        </div>

        {/* right: ticket + position */}
        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          {stock?.removed ? (
            <Card className="p-5">
              <div className="flex items-center gap-2 font-semibold text-down">
                <IconTrashX size={18} /> Removed after reports
              </div>
              <p className="mt-2 text-sm text-ink-300">
                Players reported {stock.symbol} as {REASON_LABELS[stock.delisting?.reason] ?? 'breaking the rules'}, so it was
                taken off the market.
                {stock.delisting &&
                  ` Its ${stock.delisting.holders} holder${stock.delisting.holders === 1 ? ' was' : 's were'} paid back ${fmtAura(
                    stock.delisting.auraRefunded,
                  )} in aura at the pool's price.`}
              </p>
            </Card>
          ) : stock ? (
            <TradeTicket stock={stock} owned={holding?.shares ?? 0} onTraded={onTraded} />
          ) : (
            <Skeleton className="h-[520px] rounded-card" />
          )}

          {holding && (
            <Card className="p-5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">Your position</h3>
                <Quip>{pnlQuip(holding.avgCost ? ((holding.price - holding.avgCost) / holding.avgCost) * 100 : 0)}</Quip>
              </div>
              {locked && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-400">
                  <IconLock size={13} /> Your meme's shares unlock {new Date(stock.creatorLockedUntil).toLocaleString()}
                </p>
              )}
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <Stat label="Shares" value={fmtShares(holding.shares)} />
                <Stat label="Value" value={fmtAura(holding.value)} />
                <Stat label="Avg cost" value={fmtPrice(holding.avgCost)} />
                <Stat
                  label="Profit"
                  value={<span className={textFor(holding.profit)}>{fmtSigned(holding.profit)}</span>}
                />
              </dl>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div>
      <dt className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{label}</dt>
      <dd className="num mt-1 text-ink-100">{value}</dd>
    </div>
  )
}
