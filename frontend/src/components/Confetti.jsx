import { useMemo } from 'react'

// Small one-shot burst from the centre of its (relative) parent, e.g. the Pump/Dump button.
// Remount it (change `key`) to fire again.
export function Confetti({ count = 22, color = 'var(--color-up)', Icon }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5
        const dist = 35 + Math.random() * 55
        return {
          dx: `${Math.cos(angle) * dist * 1.8}px`,
          dy: `${Math.sin(angle) * dist - 25}px`,
          rot: `${Math.random() * 720 - 360}deg`,
          delay: `${Math.random() * 80}ms`,
          isIcon: Icon && i % 7 === 0,
        }
      }),
    [count, Icon],
  )
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="absolute animate-confetti"
          style={{ '--dx': p.dx, '--dy': p.dy, '--rot': p.rot, animationDelay: p.delay, color, filter: 'drop-shadow(0 0 1.5px rgb(0 0 0 / 0.7))' }}
        >
          {p.isIcon ? <Icon size={14} /> : <span className="block h-2 w-1 rounded-sm bg-current" />}
        </span>
      ))}
    </div>
  )
}
