import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.js'

// Watchlists belong to the logged-in account (backend: /watchlist for memes, /trader-watchlist for
// traders), so they follow you between devices and two people sharing a browser each keep their own.
const OLD_KEY = 'memex:hodl' // the browser-wide meme list from before watchlists were per account
const EMPTY = new Set()

function readOldList() {
  try {
    return JSON.parse(localStorage.getItem(OLD_KEY) || '[]')
  } catch {
    return []
  }
}

// One account-wide set of keys, saved on the server. Empty when logged out; the provider keeps it
// across page changes. `normalize` turns a key into the form it's compared in.
function useSavedSet(userId, { load, add, remove, normalize = (k) => k }) {
  const [saved, setSaved] = useState(null)
  const pending = useRef(new Set())
  const ready = saved != null && saved.userId === userId
  const list = ready ? saved.keys : EMPTY

  useEffect(() => {
    setSaved(null)
    if (!userId) return
    let cancelled = false
    ;(async () => {
      try {
        const keys = await load(() => cancelled)
        if (!cancelled) setSaved({ userId, keys: new Set(keys.map(normalize)) })
      } catch {
        if (!cancelled) setSaved({ userId, keys: EMPTY })
      }
    })()
    return () => {
      cancelled = true
    }
    // load/normalize are module-level functions, fixed per hook
  }, [userId])

  // Add or remove straight away, then save; undo if saving fails.
  const toggle = useCallback(async (raw) => {
    const item = normalize(raw)
    const key = `${userId}:${item}`
    if (!ready || pending.current.has(key)) return
    pending.current.add(key)
    const adding = !list.has(item)
    const flip = (on) =>
      setSaved((prev) => {
        if (prev?.userId !== userId) return prev
        const keys = new Set(prev.keys)
        on ? keys.add(item) : keys.delete(item)
        return { userId, keys }
      })
    flip(adding)
    try {
      await (adding ? add(raw) : remove(raw))
    } catch {
      flip(!adding)
    } finally {
      pending.current.delete(key)
    }
  }, [list, ready, userId])
  return [list, toggle, ready]
}

// Memes, by symbol.
async function loadMemes(isCancelled) {
  let { symbols } = await api.watchlist()
  if (isCancelled()) return symbols
  // One-time move: memes starred in this browser before go to the first account that logs in
  // with an empty watchlist. The browser copy is then cleared, so it can't leak into another account.
  const old = readOldList()
  if (old.length) {
    if (!symbols.length) {
      for (const sym of old) {
        if (isCancelled()) return symbols
        try {
          ;({ symbols } = await api.watch(sym))
        } catch {
          // meme no longer listed; skip it
        }
      }
    }
    if (isCancelled()) return symbols
    try {
      localStorage.removeItem(OLD_KEY)
    } catch {
      // storage unavailable
    }
  }
  return symbols
}
const MEMES = { load: loadMemes, add: api.watch, remove: api.unwatch }

export function useWatchlist(userId) {
  return useSavedSet(userId, MEMES)
}

// Traders (players and bots), by username. Usernames are case-insensitive, so they're kept lowercase.
const TRADERS = {
  load: async () => (await api.traderWatchlist()).usernames,
  add: api.watchTrader,
  remove: api.unwatchTrader,
  normalize: (name) => name.toLowerCase(),
}

export function useTraderWatchlist(userId) {
  return useSavedSet(userId, TRADERS)
}
