// Small shared UI primitives. Keep styling here so pages stay readable.
import { direction, fmtAura, fmtPct } from '../lib/format.js'
import { memeLook } from '../lib/memes.js'

const buttonVariants = {
  primary:
    'bg-accent text-ink-950 hover:brightness-110 shadow-[0_0_0_1px_rgb(198_244_50/0.4),0_8px_30px_-8px_rgb(198_244_50/0.5)]',
  buy: 'bg-up text-ink-950 hover:brightness-110 shadow-[0_8px_30px_-10px_rgb(47_214_123/0.7)]',
  sell: 'bg-down text-white hover:brightness-110 shadow-[0_8px_30px_-10px_rgb(255_77_94/0.7)]',
  secondary: 'bg-ink-800 text-ink-100 ring-1 ring-ink-600 hover:bg-ink-700',
  ghost: 'text-ink-300 hover:text-ink-100 hover:bg-ink-800',
}

export function Button({ variant = 'primary', className = '', children, ...props }) {
  return (
    <button
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none ${buttonVariants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

export function Card({ className = '', children, ...props }) {
  return (
    <div className={`rounded-card bg-ink-900/80 ring-1 ring-ink-700 ${className}`} {...props}>
      {children}
    </div>
  )
}

export function SectionTitle({ children, aside }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <h2 className="text-lg font-semibold tracking-tight">{children}</h2>
      {aside}
    </div>
  )
}

export function LiveDot({ tone = 'accent' }) {
  const color = tone === 'down' ? 'bg-down' : tone === 'up' ? 'bg-up' : 'bg-accent'
  return <span className={`inline-block size-1.5 rounded-full ${color} animate-pulse-dot`} />
}

const dirText = { up: 'text-up', down: 'text-down', flat: 'text-ink-400' }
const dirChip = {
  up: 'bg-up/12 text-up ring-up/25',
  down: 'bg-down/12 text-down ring-down/25',
  flat: 'bg-ink-800 text-ink-300 ring-ink-600',
}

// Percentage change, coloured by direction. `chip` renders it as a pill.
export function Change({ pct, chip = false, className = '' }) {
  const d = direction(pct)
  const arrow = d === 'up' ? '▲' : d === 'down' ? '▼' : '•'
  if (chip) {
    return (
      <span className={`num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${dirChip[d]} ${className}`}>
        <span className="text-[9px]">{arrow}</span>
        {fmtPct(pct)}
      </span>
    )
  }
  return (
    <span className={`num inline-flex items-center gap-1 ${dirText[d]} ${className}`}>
      <span className="text-[0.7em]">{arrow}</span>
      {fmtPct(pct)}
    </span>
  )
}

export const textFor = (n) => dirText[direction(n)]

// Emoji tile with the meme's gradient.
export function MemeAvatar({ symbol, size = 'md' }) {
  const look = memeLook(symbol)
  const sizes = {
    sm: 'size-8 text-base rounded-lg',
    md: 'size-10 text-xl rounded-xl',
    lg: 'size-14 text-3xl rounded-2xl',
    xl: 'size-20 text-5xl rounded-3xl',
  }
  return (
    <span
      className={`grid shrink-0 place-items-center ring-1 ring-white/10 ${sizes[size]}`}
      style={{ background: `linear-gradient(135deg, ${look.from}, ${look.to})` }}
      aria-hidden
    >
      <span className="drop-shadow-[0_2px_4px_rgb(0_0_0/0.35)]">{look.emoji}</span>
    </span>
  )
}

export function Aura({ value, className = '' }) {
  return (
    <span className={`num text-aura ${className}`}>
      {fmtAura(value)}
      <span className="ml-1 text-[0.75em] opacity-70">aura</span>
    </span>
  )
}

export function Skeleton({ className = '' }) {
  return <div className={`animate-pulse rounded-lg bg-ink-800 ${className}`} />
}

export function ErrorNote({ children }) {
  return (
    <div className="rounded-xl bg-down/10 px-4 py-3 text-sm text-down ring-1 ring-down/25">{children}</div>
  )
}
