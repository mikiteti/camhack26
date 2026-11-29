import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

// Fetches `fn` now and every `intervalMs` (the backend has no push updates).
// Pauses while the tab is hidden. `deps` re-trigger an immediate fetch.
// `keepPrevious`: when deps change, keep showing the old data until the new data arrives
// (no flash back to the loading state). Answers to requests made before the last deps
// change are ignored, so fast toggling never shows an out-of-date result.
// JSON text of a poll result, or null if it can't be compared that way.
function sameJson(value) {
  try {
    return JSON.stringify(value) ?? null
  } catch {
    return null
  }
}

export function usePoll(fn, intervalMs, deps = [], { keepPrevious = false } = {}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [stale, setStale] = useState(false)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const generation = useRef(0)
  const lastJson = useRef(null) // the last result, serialised, to spot polls that changed nothing

  const refresh = useCallback(async () => {
    const gen = generation.current
    try {
      const result = await fnRef.current()
      if (gen !== generation.current) return result
      // Same data as last time: keep the old object, so nothing that uses it redraws.
      const json = sameJson(result)
      if (json === null || json !== lastJson.current) {
        lastJson.current = json
        setData(result)
      }
      setError(null)
      setStale(false)
      return result
    } catch (e) {
      if (gen === generation.current) setError(e)
      return null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    generation.current++
    lastJson.current = null
    if (keepPrevious) setStale(true)
    else setData(null)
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

  return { data, error, refresh, stale, loading: data === null && error === null }
}

// Minimal hash router: #/ , #/stock/WIFI , #/portfolio , #/leaderboard , #/friends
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
  if (parts[0] === 'profile') return { page: 'profile' }
  if (parts[0] === 'list') return { page: 'list' }
  if (parts[0] === 'news') return { page: 'news' }
  return { page: 'market' }
}

export const href = {
  market: '#/',
  stock: (symbol) => `#/stock/${symbol}`,
  portfolio: '#/portfolio',
  leaderboard: '#/leaderboard',
  user: (username) => `#/user/${encodeURIComponent(username)}`,
  friends: '#/friends',
  profile: '#/profile',
  list: '#/list',
  news: '#/news',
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
