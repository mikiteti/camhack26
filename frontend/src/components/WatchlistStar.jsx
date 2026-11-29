import { IconStar, IconStarFilled } from '@tabler/icons-react'
import { useStore } from '../lib/store.jsx'

export function StockNameWithStar({ symbol, children, className = '', tabIndex }) {
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle ${className}`}>
      {children}
      <WatchlistStar symbol={symbol} className="relative z-10" tabIndex={tabIndex} />
    </span>
  )
}

export function WatchlistStar({ symbol, className = '', tabIndex }) {
  const { watchlist, toggleWatchlist, watchlistBusy } = useStore()
  const starred = watchlist.has(symbol)
  const label = starred ? `Remove ${symbol} from watchlist` : `Add ${symbol} to watchlist`
  const Icon = starred ? IconStarFilled : IconStar

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      tabIndex={tabIndex}
      disabled={watchlistBusy}
      onClick={() => toggleWatchlist(symbol)}
      className={`inline-grid shrink-0 cursor-pointer place-items-center align-middle transition disabled:cursor-wait ${starred ? 'text-accent' : 'text-ink-600 hover:text-ink-300'} ${className}`}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  )
}
