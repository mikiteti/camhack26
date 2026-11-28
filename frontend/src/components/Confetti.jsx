import { useMemo } from 'react'

// Both palettes: greens for the party, a dash of red for heat.
const COLORS = ['#95ba95', '#458162', '#c3dcc0', '#6fd394', '#ea3323', '#27534f']

// One-shot burst. Remount it (change `key`) to fire again.
export function Confetti({ count = 36, Icon }) {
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
          isIcon: Icon && i % 6 === 0,
        }
      }),
    [count, Icon],
  )
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center overflow-visible" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="absolute animate-confetti"
          style={{ '--dx': p.dx, '--dy': p.dy, '--rot': p.rot, animationDelay: p.delay }}
        >
          {p.isIcon ? (
            <Icon size={18} className="text-accent" />
          ) : (
            <span className="block h-2.5 w-1.5 rounded-sm" style={{ background: p.color }} />
          )}
        </span>
      ))}
    </div>
  )
}
