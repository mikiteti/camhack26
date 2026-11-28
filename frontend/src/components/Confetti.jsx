import { useMemo } from 'react'

const COLORS = ['#c6f432', '#2fd67b', '#b794ff', '#ff5c39', '#38bdf8', '#facc15']

// One-shot burst. Remount it (change `key`) to fire again.
export function Confetti({ count = 36, emoji }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4
        const dist = 80 + Math.random() * 120
        return {
          dx: `${Math.cos(angle) * dist}px`,
          dy: `${Math.sin(angle) * dist - 60}px`,
          rot: `${Math.random() * 720 - 360}deg`,
          color: COLORS[i % COLORS.length],
          delay: `${Math.random() * 80}ms`,
          isEmoji: emoji && i % 6 === 0,
        }
      }),
    [count, emoji],
  )
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center overflow-visible" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="absolute animate-confetti"
          style={{ '--dx': p.dx, '--dy': p.dy, '--rot': p.rot, animationDelay: p.delay }}
        >
          {p.isEmoji ? (
            <span className="text-lg">{emoji}</span>
          ) : (
            <span className="block h-2.5 w-1.5 rounded-sm" style={{ background: p.color }} />
          )}
        </span>
      ))}
    </div>
  )
}
