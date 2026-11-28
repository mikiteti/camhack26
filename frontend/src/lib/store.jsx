import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api.js'
import { usePoll } from './hooks.js'

// App-wide state: the logged-in user, their portfolio, and the live stock list.
//
// Aura has ONE source of truth: GET /portfolio. The navbar pill, the portfolio page,
// the stock page position and the trade ticket all read `portfolio` from here, and it
// is refreshed on the same 5 s beat as prices plus straight after every trade, so the
// numbers can never disagree. /auth/me is only used to find out who is logged in.
const StoreContext = createContext(null)

const POLL_MS = 5000

export function StoreProvider({ children }) {
  const [user, setUser] = useState(undefined) // undefined = still checking, null = logged out
  const [portfolio, setPortfolio] = useState(null)
  const [unread, setUnread] = useState(0) // unread reactions + messages from friends
  const [board, setBoard] = useState(null) // you + friends with net worth and buy/sell counts (for rank titles)
  const [game, setGameState] = useState(null) // XP, level, streak, best Brainrot score (/api/game/profile)
  const [levelUp, setLevelUp] = useState(null) // level number to celebrate, or null
  const lastLevel = useRef(null)
  const [authModal, setAuthModal] = useState(null) // null | 'login' | 'register'
  const latestRequest = useRef(0)

  const stocksPoll = usePoll(() => api.stocks().then((d) => d.stocks), POLL_MS)

  const clearSession = useCallback(() => {
    setUser(null)
    setPortfolio(null)
    setUnread(0)
    setBoard(null)
    setGameState(null)
    lastLevel.current = null
  }, [])

  const refreshBoard = useCallback(async () => {
    try {
      const { board } = await api.friendsBoard()
      setBoard(board)
    } catch {
      // not fatal: ranks just don't show
    }
  }, [])

  // Any new game profile goes through here, so a level-up is noticed wherever it came from
  // (a trade, a quest, the daily reward, the Brainrot Test).
  const setGame = useCallback((profile) => {
    if (!profile) return
    if (lastLevel.current != null && profile.level > lastLevel.current) setLevelUp(profile.level)
    lastLevel.current = profile.level
    setGameState(profile)
  }, [])

  const refreshGame = useCallback(async () => {
    try {
      const { profile } = await api.gameProfile()
      setGame(profile)
      return profile
    } catch {
      return null
    }
  }, [setGame])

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
      setPortfolio(p)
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
    refreshGame()
    let n = 0
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      refreshPortfolio()
      n++
      if (n % 2 === 0) refreshUnread() // inbox every 10 s
      if (n % 6 === 0) refreshBoard() // ranks every 30 s
      if (n % 3 === 0) refreshGame() // XP every 15 s
    }
    const id = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [userId, refreshPortfolio, refreshUnread, refreshBoard, refreshGame])

  const login = useCallback(async (mode, username, password) => {
    const { user } = mode === 'register' ? await api.register(username, password) : await api.login(username, password)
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
      refreshGame() // trades earn XP
      stocksPoll.refresh()
    },
    [refreshPortfolio, refreshBoard, refreshGame, stocksPoll.refresh],
  )

  // Set the aura balance directly (e.g. after the daily reward pays out).
  const setAura = useCallback((aura) => {
    setUser((u) => (u ? { ...u, aura } : u))
    setPortfolio((p) => (p ? { ...p, aura, netWorth: aura + p.holdingsValue } : p))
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
      unread,
      setUnread,
      refreshUnread,
      board,
      me: board?.find((b) => b.isMe) ?? null,
      refreshBoard,
      game,
      setGame,
      refreshGame,
      levelUp,
      clearLevelUp: () => setLevelUp(null),
      afterTrade,
      setAura,
      login,
      logout,
      authModal,
      openAuth,
      closeAuth,
      stocks: stocksPoll.data,
      stocksError: stocksPoll.error,
      refreshStocks: stocksPoll.refresh,
    }),
    [user, portfolio, refreshPortfolio, unread, refreshUnread, board, refreshBoard, game, setGame, refreshGame, levelUp, afterTrade, setAura, login, logout, authModal, openAuth, closeAuth, stocksPoll.data, stocksPoll.error, stocksPoll.refresh],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export const useStore = () => useContext(StoreContext)
