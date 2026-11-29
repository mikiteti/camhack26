import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.js'

// The watchlist belongs to the logged-in account (backend: /watchlist), so it follows you between
// devices and two people sharing a browser each keep their own.
const OLD_KEY = 'memex:hodl' // the browser-wide list from before watchlists were per account
const EMPTY = new Set()

function readOldList() {
  try {
    return JSON.parse(localStorage.getItem(OLD_KEY) || '[]')
  } catch {
    return []
  }
}

// Empty when logged out. The provider keeps the list across page changes.
export function useWatchlist(userId) {
  const [saved, setSaved] = useState(null)
  const pending = useRef(new Set())
  const ready = saved != null && saved.userId === userId
  const list = ready ? saved.symbols : EMPTY

  useEffect(() => {
    setSaved(null)
    if (!userId) return
    let cancelled = false
    ;(async () => {
      try {
        let { symbols } = await api.watchlist()
        if (cancelled) return
        // One-time move: memes starred in this browser before go to the first account that logs in
        // with an empty watchlist. The browser copy is then cleared, so it can't leak into another account.
        const old = readOldList()
        if (old.length) {
          if (!symbols.length) {
            for (const sym of old) {
              if (cancelled) return
              try {
                ;({ symbols } = await api.watch(sym))
              } catch {
                // meme no longer listed; skip it
              }
            }
          }
          if (cancelled) return
          try {
            localStorage.removeItem(OLD_KEY)
          } catch {
            // storage unavailable
          }
        }
        if (!cancelled) setSaved({ userId, symbols: new Set(symbols) })
      } catch {
        if (!cancelled) setSaved({ userId, symbols: EMPTY })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [userId])

  // Star or unstar straight away, then save; undo if saving fails.
  const toggle = useCallback(async (symbol) => {
    const key = `${userId}:${symbol}`
    if (!ready || pending.current.has(key)) return
    pending.current.add(key)
    const adding = !list.has(symbol)
    const flip = (on) =>
      setSaved((prev) => {
        if (prev?.userId !== userId) return prev
        const symbols = new Set(prev.symbols)
        on ? symbols.add(symbol) : symbols.delete(symbol)
        return { userId, symbols }
      })
    flip(adding)
    try {
      await (adding ? api.watch(symbol) : api.unwatch(symbol))
    } catch {
      flip(!adding)
    } finally {
      pending.current.delete(key)
    }
  }, [list, ready, userId])
  return [list, toggle, ready]
}
