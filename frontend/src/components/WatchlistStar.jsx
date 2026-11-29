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

// The same star for traders: players and bots alike. Hidden on your own name.
export function TraderWatchStar({ username, size = 16, className = '' }) {
  const { user, traderWatchlist, toggleTraderWatchlist, traderWatchlistBusy } = useStore()
  if (user && user.username.toLowerCase() === username.toLowerCase()) return null
  const watched = traderWatchlist.has(username.toLowerCase())
  const label = watched ? `Remove @${username} from your watchlist` : `Add @${username} to your watchlist`
  const Icon = watched ? IconStarFilled : IconStar

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={watched}
      title={label}
      disabled={traderWatchlistBusy}
      onClick={() => toggleTraderWatchlist(username)}
      className={`inline-grid shrink-0 cursor-pointer place-items-center align-middle transition disabled:cursor-wait ${watched ? 'text-accent' : 'text-ink-600 hover:text-ink-300'} ${className}`}
    >
      <Icon size={size} aria-hidden="true" />
    </button>
  )
}
