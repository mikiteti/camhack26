// Dark / light theme. Saved per device in localStorage and applied as <html data-theme="…">,
// which swaps the colour tokens in index.css. index.html applies it before first paint.
import { useSyncExternalStore } from 'react'

const KEY = 'aurafarm:theme'
const listeners = new Set()

export function getTheme() {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

export function setTheme(theme) {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // private mode: the switch still works until reload
  }
  document.documentElement.dataset.theme = theme
  listeners.forEach((l) => l())
}

function subscribe(cb) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme || getTheme())
  return [theme, setTheme]
}
