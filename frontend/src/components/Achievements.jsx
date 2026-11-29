import { WatchlistStar } from './WatchlistStar.jsx'
// Achievement badges (backend: GET /achievements). Locked ones are greyed out with a lock.
// Clicking a badge opens a popup with what it means, how to earn it, and when it was earned.
import { IconCalendar, IconCheck, IconLock, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { ACHIEVEMENTS } from '../lib/fun.js'
import { href } from '../lib/hooks.js'
import { Skeleton } from './ui.jsx'

export function AchievementGrid({ items, compact = false }) {
  const [open, setOpen] = useState(null) // achievement item being shown

  if (!items) {
    return (
      <div className={`grid gap-2 ${compact ? 'grid-cols-5' : 'grid-cols-2 sm:grid-cols-5'}`}>
        {Array.from({ length: compact ? 5 : 10 }, (_, i) => (
          <Skeleton key={i} className={compact ? 'aspect-square' : 'h-24'} />
        ))}
      </div>
    )
  }
  // Unlocked first, then the rest in their usual order.
  const sorted = [...items].sort((a, b) => Number(b.unlocked) - Number(a.unlocked)).filter((a) => ACHIEVEMENTS[a.id])
  const popup = open && <BadgeDetails item={open} onClose={() => setOpen(null)} />

  if (compact) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {sorted.map((a) => {
          const meta = ACHIEVEMENTS[a.id]
          return (
            <button
              key={a.id}
              onClick={() => setOpen(a)}
              title={`${meta.label}${a.unlocked ? '' : ' (locked)'}`}
              aria-label={`${meta.label}${a.unlocked ? '' : ' (locked)'}: show details`}
              className={`grid size-8 cursor-pointer place-items-center rounded-lg ring-1 transition hover:ring-accent ${
                a.unlocked ? 'bg-accent-soft text-accent ring-accent/30' : 'bg-ink-900 text-ink-600 ring-ink-700'
              }`}
            >
              <meta.Icon size={16} />
            </button>
          )
        })}
        {popup}
      </div>
    )
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {sorted.map((a) => {
          const meta = ACHIEVEMENTS[a.id]
          return (
            <button
              key={a.id}
              onClick={() => setOpen(a)}
              aria-label={`${meta.label}${a.unlocked ? '' : ' (locked)'}: show details`}
              className={`relative cursor-pointer rounded-2xl p-3 text-center ring-1 transition hover:-translate-y-0.5 hover:ring-accent ${
                a.unlocked ? 'bg-brand-deep/20 ring-accent/30' : 'bg-ink-900 ring-ink-700'
              }`}
            >
              {!a.unlocked && <IconLock size={12} className="absolute right-2 top-2 text-ink-600" />}
              <span
                className={`mx-auto grid size-10 place-items-center rounded-xl ${
                  a.unlocked ? 'bg-accent text-ink-950' : 'bg-ink-800 text-ink-600'
                }`}
              >
                <meta.Icon size={20} />
              </span>
              <div className={`mt-2 text-xs font-medium leading-tight ${a.unlocked ? 'text-ink-100' : 'text-ink-400'}`}>{meta.label}</div>
              <div className={`mt-0.5 text-[10px] leading-tight ${a.unlocked ? 'text-accent' : 'text-ink-400'}`}>
                {a.unlocked ? (a.unlockedAt ? `Earned ${shortDate(a.unlockedAt)}` : 'Earned') : 'Locked'}
              </div>
            </button>
          )
        })}
      </div>
      {popup}
    </>
  )
}

const shortDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const longDate = (iso) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

// What earned this badge, in words. Backend detail is "$SYM" for trade and holding badges,
// or a count like "5 RIPs" / "3 friends".
function earnedHow(id, detail) {
  if (!detail) return null
  if (id === 'grim_reaper') return `${detail} given so far.`
  if (id === 'social_butterfly') return `${detail} right now.`
  if (!detail.startsWith('$')) return detail
  const symbol = detail.slice(1)
  const link = (
    <span className="inline-flex items-center gap-1">
      <a href={href.stock(symbol)} className="font-medium text-accent hover:underline">{symbol}</a>
      <WatchlistStar symbol={symbol} />
    </span>
  )
  switch (id) {
    case 'down_bad':
      return <>Still holding {link}, down 90% or more.</>
    case 'diamond_hands':
      return <>Holding {link} without touching it.</>
    case 'paper_hands':
      return <>Dumped {link} minutes after pumping it.</>
    case 'bought_top':
      return <>Pumped {link} right before it fell.</>
    case 'sold_bottom':
      return <>Dumped {link} right before it climbed.</>
    case 'whale':
      return <>A big trade in {link}.</>
    default:
      return <>With a trade in {link}.</>
  }
}

function BadgeDetails({ item, onClose }) {
  const meta = ACHIEVEMENTS[item.id]
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const how = item.unlocked && earnedHow(item.id, item.detail)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4 text-left">
      <div className="absolute inset-0 bg-ink-950/80 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="badge-title"
        className="relative w-full max-w-sm animate-pop-in rounded-3xl bg-ink-900 p-6 ring-1 ring-ink-700"
      >
        <button
          ref={closeRef}
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 grid size-8 cursor-pointer place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-ink-100"
        >
          <IconX size={16} />
        </button>

        <span
          className={`grid size-14 place-items-center rounded-2xl ${item.unlocked ? 'bg-accent text-ink-950' : 'bg-ink-800 text-ink-600'}`}
        >
          <meta.Icon size={28} />
        </span>
        <h2 id="badge-title" className="mt-4 text-xl font-semibold tracking-tight">
          {meta.label}
        </h2>
        <span
          className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${
            item.unlocked ? 'bg-accent-soft text-accent ring-accent/30' : 'bg-ink-800 text-ink-400 ring-ink-700'
          }`}
        >
          {item.unlocked ? <IconCheck size={12} /> : <IconLock size={12} />}
          {item.unlocked ? 'Earned' : 'Locked'}
        </span>

        <p className="meme-text mt-4 text-sm italic">{meta.meaning}</p>

        <h3 className="mt-5 font-mono text-[10px] uppercase tracking-wider text-ink-400">How to earn it</h3>
        <p className="mt-1 text-sm text-ink-100">{meta.how}</p>

        {item.unlocked && (
          <>
            <h3 className="mt-5 font-mono text-[10px] uppercase tracking-wider text-ink-400">How it was earned</h3>
            <div className="mt-1 space-y-1 text-sm text-ink-100">
              {item.unlockedAt ? (
                <p className="flex items-center gap-1.5">
                  <IconCalendar size={15} className="shrink-0 text-ink-400" /> {longDate(item.unlockedAt)}
                </p>
              ) : meta.ongoing ? (
                <p className="flex items-center gap-1.5 text-ink-300">
                  <IconCalendar size={15} className="shrink-0 text-ink-400" /> Active right now
                </p>
              ) : null}
              {how && <p>{how}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
