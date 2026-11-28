// "Report" on a stock page: pick a reason. Enough reports from real players remove the meme
// and pay its holders back (backend/src/delist.js).
import { IconCheck, IconFlag } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { usePoll } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'

const REASONS = [
  { id: 'indecent', label: 'Indecent', blurb: 'Nudity, gore or anything NSFW' },
  { id: 'duplicate', label: 'Duplicate', blurb: 'Copies a meme that is already listed' },
  { id: 'mean', label: 'Mean', blurb: 'Bullying, hate or targets a real person' },
  { id: 'not_meme', label: 'Not a meme', blurb: 'Spam, ads or just not a meme' },
]

export function ReportButton({ stock, onDelisted }) {
  const { user, openAuth, afterTrade } = useStore()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const status = usePoll(() => api.reports(stock.symbol), 0, [stock.symbol, user?.id])
  const box = useRef(null)
  const mine = status.data?.mine

  useEffect(() => {
    if (!open) return
    const close = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  if (stock.removed) return null
  const isCreator = user && stock.creator === user.username

  const send = async (reason) => {
    setBusy(true)
    setError(null)
    try {
      const res = await api.report(stock.symbol, reason)
      status.refresh()
      setOpen(false)
      if (res.delisted) {
        afterTrade(res)
        onDelisted?.()
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        disabled={isCreator}
        title={isCreator ? "You can't report your own meme" : 'Report this meme'}
        onClick={() => (user ? setOpen((o) => !o) : openAuth('login'))}
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition disabled:cursor-not-allowed disabled:opacity-40 ${
          mine ? 'bg-down/10 text-down ring-down/30' : 'text-ink-400 ring-ink-700 hover:text-ink-100 hover:ring-ink-500'
        }`}
      >
        <IconFlag size={14} /> {mine ? 'Reported' : 'Report'}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-72 rounded-2xl bg-ink-900 p-2 shadow-2xl ring-1 ring-ink-700">
          <p className="px-2 pb-2 pt-1 text-xs text-ink-400">
            What's wrong with {stock.symbol}? Enough reports remove it, and holders get paid back in aura.
          </p>
          {REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              disabled={busy}
              onClick={() => send(r.id)}
              className="flex w-full cursor-pointer items-start gap-2 rounded-xl px-2 py-2 text-left hover:bg-ink-800 disabled:opacity-50"
            >
              <span className="mt-0.5 w-4 text-down">{mine === r.id && <IconCheck size={14} />}</span>
              <span>
                <span className="block text-sm font-medium text-ink-100">{r.label}</span>
                <span className="block text-xs text-ink-400">{r.blurb}</span>
              </span>
            </button>
          ))}
          {error && <p className="px-2 pt-1 text-xs text-down">{error}</p>}
          {status.data && (
            <p className="px-2 pt-2 text-[11px] text-ink-400">
              {status.data.reports} of {status.data.needed} reports needed to remove it
            </p>
          )}
        </div>
      )}
    </div>
  )
}
