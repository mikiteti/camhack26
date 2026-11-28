// Achievement badges (backend: GET /achievements). Locked ones are greyed out with a lock.
import { IconLock } from '@tabler/icons-react'
import { ACHIEVEMENTS } from '../lib/fun.js'
import { Skeleton } from './ui.jsx'

export function AchievementGrid({ items, compact = false }) {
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
  const sorted = [...items].sort((a, b) => Number(b.unlocked) - Number(a.unlocked))

  if (compact) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {sorted.map((a) => {
          const meta = ACHIEVEMENTS[a.id]
          if (!meta) return null
          return (
            <span
              key={a.id}
              title={`${meta.label}${a.unlocked ? (a.detail ? ` · ${a.detail}` : '') : ' (locked)'}: ${meta.desc}`}
              className={`grid size-8 place-items-center rounded-lg ring-1 ${
                a.unlocked ? 'bg-accent-soft text-accent ring-accent/30' : 'bg-ink-900 text-ink-600 ring-ink-700'
              }`}
            >
              <meta.Icon size={16} />
            </span>
          )
        })}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {sorted.map((a) => {
        const meta = ACHIEVEMENTS[a.id]
        if (!meta) return null
        return (
          <div
            key={a.id}
            title={meta.desc}
            className={`relative rounded-2xl p-3 text-center ring-1 transition ${
              a.unlocked ? 'bg-gradient-to-b from-brand-deep/30 to-ink-900 ring-accent/30' : 'bg-ink-900 ring-ink-700'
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
            <div className="mt-0.5 text-[10px] leading-tight text-ink-400">{a.unlocked ? a.detail ?? 'Unlocked' : meta.desc}</div>
          </div>
        )
      })}
    </div>
  )
}
