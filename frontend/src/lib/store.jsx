import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { registerStockIcons } from './memeArtwork.js'
import { api } from './api.js'
import { usePoll } from './hooks.js'
import { useTraderWatchlist, useWatchlist } from './watchlist.js'

// App-wide state: the logged-in user, their portfolio, and the live stock list.
//
// Aura has ONE source of truth: GET /portfolio. The navbar pill, the portfolio page,
// the stock page position and the trade ticket all read `portfolio` from here, and it
// is refreshed on the same 5 s beat as prices plus straight after every trade, so the
// numbers can never disagree. /auth/me is only used to find out who is logged in.
const StoreContext = createContext(null)
// Prices live in their own context: they refresh every few seconds, and only the components that
// show prices (useStocks) should redraw then, not everything that reads the store.
const StocksContext = createContext(null)

// Keep the old object when new data is identical, so a poll that changed nothing redraws nothing.
const keepIfSame = (next) => (prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next)

const POLL_MS = 5000

export function StoreProvider({ children }) {
  const [user, setUser] = useState(undefined) // undefined = still checking, null = logged out
  const [watchlist, toggleWatch, watchlistReady] = useWatchlist(user?.id)
  const [traderWatchlist, toggleTraderWatch, traderWatchlistReady] = useTraderWatchlist(user?.id)
  const [portfolio, setPortfolio] = useState(null)
  const [unread, setUnread] = useState(0) // unread reactions + messages from friends
  const [board, setBoard] = useState(null) // you + friends with net worth and buy/sell counts (for rank titles)
  const [authModal, setAuthModal] = useState(null) // null | 'login' | 'register'
  const latestRequest = useRef(0)

  const stocksPoll = usePoll(() => api.stocks().then((d) => registerStockIcons(d.stocks)), POLL_MS)

  const clearSession = useCallback(() => {
    setUser(null)
    setPortfolio(null)
    setUnread(0)
    setBoard(null)
  }, [])

  const refreshBoard = useCallback(async () => {
    try {
      const { board } = await api.friendsBoard()
      setBoard(keepIfSame(board))
    } catch {
      // not fatal: ranks just don't show
    }
  }, [])

  const refreshUnread = useCallback(async () => {
    try {
      const { unread } = await api.inbox(1)
      setUnread(unread)
    } catch {
      // ignore; the portfolio poll handles logged-out state
    }
  }, [])

  // Fetch the portfolio and copy its aura onto the user, so both always match.
  // Responses that arrive out of order are dropped, so an older poll can't
  // overwrite the balance from a newer trade.
  const refreshPortfolio = useCallback(async () => {
    const id = ++latestRequest.current
    try {
      const p = await api.portfolio()
      if (id !== latestRequest.current) return null
      setPortfolio(keepIfSame(p))
      setUser((u) => (u && u.aura !== p.aura ? { ...u, aura: p.aura } : u))
      return p
    } catch (e) {
      if (e.status === 401 && id === latestRequest.current) clearSession()
      return null
    }
  }, [clearSession])

  // Who is logged in? Checked once on load.
  useEffect(() => {
    api.me().then(
      ({ user }) => setUser(user),
      () => clearSession(),
    )
  }, [clearSession])

  // While logged in, poll the portfolio alongside prices.
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    refreshPortfolio()
    refreshUnread()
    refreshBoard()
    let n = 0
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      refreshPortfolio()
      n++
      if (n % 2 === 0) refreshUnread() // inbox every 10 s
      if (n % 6 === 0) refreshBoard() // ranks every 30 s
    }
    const id = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [userId, refreshPortfolio, refreshUnread, refreshBoard])

  const login = useCallback(async (mode, username, password, captchaId, captchaAnswer) => {
    const { user } = mode === 'register'
      ? await api.register(username, password, captchaId, captchaAnswer)
      : await api.login(username, password)
    setPortfolio(null)
    setUser(user)
    setAuthModal(null)
    return user
  }, [])

  const logout = useCallback(async () => {
    await api.logout().catch(() => {})
    latestRequest.current++ // ignore any portfolio request still in flight
    clearSession()
  }, [clearSession])

  // After a trade: show the balance from the trade response instantly, then
  // refetch the portfolio and prices so holdings and net worth catch up together.
  const afterTrade = useCallback(
    (res) => {
      latestRequest.current++ // a poll that started before the trade is now stale
      setUser((u) => (u ? { ...u, aura: res.aura } : u))
      setPortfolio((p) => (p ? { ...p, aura: res.aura } : p))
      refreshPortfolio()
      refreshBoard()
      stocksPoll.refresh()
    },
    [refreshPortfolio, refreshBoard, stocksPoll.refresh],
  )

  // Set the aura balance directly (e.g. after the daily reward pays out).
  const setAura = useCallback((aura) => {
    setUser((u) => (u ? { ...u, aura } : u))
    setPortfolio((p) => (p ? { ...p, aura, netWorth: aura + p.holdingsValue + (p.shortValue ?? 0) } : p))
  }, [])

  // Stable identities, so components that depend on them don't re-run effects on every poll.
  const openAuth = useCallback((mode = 'login') => setAuthModal(mode), [])
  const closeAuth = useCallback(() => setAuthModal(null), [])

  const value = useMemo(
    () => ({
      user,
      // Cash balance. Always equal to portfolio.aura once the portfolio has loaded.
      aura: portfolio?.aura ?? user?.aura ?? null,
      portfolio,
      refreshPortfolio,
      watchlist,
      watchlistBusy: user === undefined || Boolean(user && !watchlistReady),
      toggleWatchlist: (symbol) => user ? toggleWatch(symbol) : openAuth('login'),
      // Traders you follow, as lowercase usernames.
      traderWatchlist,
      traderWatchlistBusy: user === undefined || Boolean(user && !traderWatchlistReady),
      toggleTraderWatchlist: (username) => user ? toggleTraderWatch(username) : openAuth('login'),
      unread,
      setUnread,
      refreshUnread,
      board,
      me: board?.find((b) => b.isMe) ?? null,
      refreshBoard,
      afterTrade,
      setAura,
      login,
      logout,
      updateUser: setUser,
      authModal,
      openAuth,
      closeAuth,
    }),
    [user, portfolio, refreshPortfolio, watchlist, toggleWatch, watchlistReady, traderWatchlist, toggleTraderWatch, traderWatchlistReady, unread, refreshUnread, board, refreshBoard, afterTrade, setAura, login, logout, authModal, openAuth, closeAuth],
  )
  const stocks = useMemo(
    () => ({ stocks: stocksPoll.data, stocksError: stocksPoll.error, refreshStocks: stocksPoll.refresh }),
    [stocksPoll.data, stocksPoll.error, stocksPoll.refresh],
  )

  return (
    <StoreContext.Provider value={value}>
      <StocksContext.Provider value={stocks}>{children}</StocksContext.Provider>
    </StoreContext.Provider>
  )
}

export const useStore = () => useContext(StoreContext)
// { stocks, stocksError, refreshStocks }: the live price list.
export const useStocks = () => useContext(StocksContext)
