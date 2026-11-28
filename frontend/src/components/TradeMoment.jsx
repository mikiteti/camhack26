// Over-the-top reactions after a trade. Full-screen for the big moments, a small toast for
// the first trade of the day. Click anywhere (or wait) to dismiss.
import { IconBell, IconCrown, IconMoodSadDizzy, IconRocket } from '@tabler/icons-react'
import { useEffect, useMemo } from 'react'

const MOMENTS = {
  moon: {
    title: 'TO THE MOON',
    Icon: IconRocket,
    backdrop: 'bg-[radial-gradient(circle_at_50%_60%,rgb(69_129_98/0.55),rgb(10_23_27/0.92)_70%)]',
    text: 'text-accent',
  },
  skill: {
    title: 'skill issue',
    Icon: IconMoodSadDizzy,
    backdrop: 'bg-ink-950/85 backdrop-grayscale',
    text: 'text-ink-300',
  },
  top: {
    title: 'you sold the top, legend',
    Icon: IconCrown,
    backdrop: 'bg-[radial-gradient(circle_at_50%_50%,rgb(251_191_36/0.25),rgb(10_23_27/0.92)_70%)]',
    text: 'text-amber-300',
  },
}

export function TradeMoment({ moment, onClose }) {
  useEffect(() => {
    if (!moment) return
    const t = setTimeout(onClose, moment.kind === 'open' ? 3500 : 2600)
    return () => clearTimeout(t)
  }, [moment, onClose])

  const rockets = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        left: `${4 + ((i * 37) % 92)}%`,
        delay: `${(i % 7) * 0.12}s`,
        size: 22 + ((i * 13) % 26),
      })),
    [],
  )

  if (!moment) return null

  if (moment.kind === 'open') {
    return (
      <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4">
        <div className="flex animate-pop-in items-center gap-2.5 rounded-full bg-ink-800 px-4 py-2.5 text-sm text-ink-100 shadow-2xl ring-1 ring-ink-600">
          <IconBell size={18} className="animate-[wiggle_0.6s_ease-in-out_2] text-amber-300" />
          <span className="meme-text font-medium">Market open. Bell rings. Nobody cares.</span>
        </div>
      </div>
    )
  }

  const m = MOMENTS[moment.kind]
  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onClose}
      className={`fixed inset-0 z-50 grid cursor-pointer animate-[moment_2.6s_ease-out_forwards] place-items-center overflow-hidden ${m.backdrop}`}
    >
      {moment.kind === 'moon' &&
        rockets.map((r, i) => (
          <IconRocket
            key={i}
            size={r.size}
            className="absolute -bottom-16 animate-[rise_1.8s_ease-in_forwards] text-accent"
            style={{ left: r.left, animationDelay: r.delay }}
            aria-hidden
          />
        ))}
      <div className="relative px-6 text-center">
        <m.Icon size={72} stroke={1.5} className={`mx-auto ${m.text} ${moment.kind === 'skill' ? 'animate-[droop_1.2s_ease-in-out_forwards]' : 'animate-pop-in'}`} />
        <div className={`meme-text mt-4 pb-2 text-5xl font-semibold tracking-tight sm:text-7xl ${moment.kind === 'moon' ? 'italic' : ''}`}>
          {m.title}
        </div>
        {moment.sub && <div className="mt-3 text-base text-ink-300 sm:text-lg">{moment.sub}</div>}
        <div className="mt-6 text-xs text-ink-400">tap to dismiss</div>
      </div>
    </div>
  )
}
