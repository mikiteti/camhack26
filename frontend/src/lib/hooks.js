import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

// Fetches `fn` now and every `intervalMs` (the backend has no push updates).
// Pauses while the tab is hidden. `deps` re-trigger an immediate fetch.
export function usePoll(fn, intervalMs, deps = []) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const fnRef = useRef(fn)
  fnRef.current = fn

  const refresh = useCallback(async () => {
    try {
      const result = await fnRef.current()
      setData(result)
      setError(null)
      return result
    } catch (e) {
      setError(e)
      return null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setData(null)
    const tick = () => {
      if (!cancelled && document.visibilityState === 'visible') refresh()
    }
    tick()
    const id = intervalMs ? setInterval(tick, intervalMs) : null
    document.addEventListener('visibilitychange', tick)
    return () => {
      cancelled = true
      if (id) clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, refresh, ...deps])

  return { data, error, refresh, loading: data === null && error === null }
}

// Minimal hash router: #/ , #/stock/WIFI , #/portfolio , #/leaderboard , #/friends , #/play
function subscribe(cb) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (parts[0] === 'stock' && parts[1]) return { page: 'stock', symbol: parts[1].toUpperCase() }
  if (parts[0] === 'portfolio') return { page: 'portfolio' }
  if (parts[0] === 'leaderboard') return { page: 'leaderboard' }
  if (parts[0] === 'user' && parts[1]) return { page: 'user', username: decodeURIComponent(parts[1]) }
  if (parts[0] === 'friends') return { page: 'friends' }
  if (parts[0] === 'play') return { page: 'play' }
  return { page: 'market' }
}

export const href = {
  market: '#/',
  stock: (symbol) => `#/stock/${symbol}`,
  portfolio: '#/portfolio',
  leaderboard: '#/leaderboard',
  user: (username) => `#/user/${encodeURIComponent(username)}`,
  friends: '#/friends',
  play: '#/play',
}

// Remembers the previous value of a number to flash green/red when it changes.
export function useFlash(value) {
  const prev = useRef(value)
  const [flash, setFlash] = useState(null)
  useEffect(() => {
    if (prev.current != null && value != null && value !== prev.current) {
      setFlash(value > prev.current ? 'up' : 'down')
      const t = setTimeout(() => setFlash(null), 900)
      prev.current = value
      return () => clearTimeout(t)
    }
    prev.current = value
  }, [value])
  return flash
}
