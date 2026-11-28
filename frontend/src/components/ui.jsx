// Small shared UI primitives. Keep styling here so pages stay readable.
import { IconCaretDownFilled, IconCaretUpFilled } from '@tabler/icons-react'
import { direction, fmtAura, fmtPct } from '../lib/format.js'
import { memeArtwork, memePhoto } from '../lib/memeArtwork.js'
import { memeLook } from '../lib/memes.js'

const buttonVariants = {
  primary:
    'bg-accent text-ink-950 hover:brightness-110 shadow-[0_0_0_1px_rgb(149_186_149/0.45),0_8px_30px_-8px_rgb(149_186_149/0.45)]',
  buy: 'bg-up text-ink-950 hover:brightness-110 shadow-[0_8px_30px_-10px_rgb(111_211_148/0.6)]',
  sell: 'bg-sell text-white hover:bg-down shadow-[0_8px_30px_-10px_rgb(234_51_35/0.6)]',
  secondary: 'bg-ink-800 text-ink-100 ring-1 ring-ink-600 hover:bg-ink-700',
  ghost: 'text-ink-300 hover:text-ink-100 hover:bg-ink-800',
}

export function Button({ variant = 'primary', className = '', children, ...props }) {
  return (
    <button
      className={`inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none ${buttonVariants[variant]} ${className}`}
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
  if (chip) {
    return (
      <span className={`num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${dirChip[d]} ${className}`}>
        <DirIcon d={d} size={10} />
        {fmtPct(pct)}
      </span>
    )
  }
  return (
    <span className={`num inline-flex items-center gap-1 ${dirText[d]} ${className}`}>
      <DirIcon d={d} size="0.85em" />
      {fmtPct(pct)}
    </span>
  )
}

// Up / down caret for price changes (flat shows a small dot).
export function DirIcon({ d, size = 12 }) {
  if (d === 'up') return <IconCaretUpFilled size={size} aria-hidden />
  if (d === 'down') return <IconCaretDownFilled size={size} aria-hidden />
  return <span className="inline-block size-1 rounded-full bg-current" aria-hidden />
}

// Small artwork mark for the ticker tape.
export function MemeIcon({ symbol, ...props }) {
  const photo = memePhoto(symbol)
  if (photo) {
    const { size = 16, className } = props
    return (
      <span className={`grid shrink-0 overflow-hidden rounded ${className ?? ''}`} style={{ width: size, height: size }} aria-hidden>
        <MemeThumbnail src={photo} symbol={symbol} />
      </span>
    )
  }
  const artwork = memeArtwork(symbol)
  if (artwork) {
    const { size = 16, className } = props
    if (symbol === '67') {
      return (
        <span className={`flex shrink-0 items-center ${className ?? ''}`} aria-hidden>
          {artwork.map((src) => <img key={src} src={src} alt="" width={size / 2} height={size / 2} />)}
        </span>
      )
    }
    return <img src={artwork[0]} alt="" width={size} height={size} className={`shrink-0 object-contain ${className ?? ''}`} decoding="async" />
  }
  const { Icon } = memeLook(symbol)
  return <Icon aria-hidden {...props} />
}

export const textFor = (n) => dirText[direction(n)]

// Artwork tile in the meme's colour.
export function MemeAvatar({ symbol, size = 'md', round = false }) {
  const look = memeLook(symbol)
  const artwork = memeArtwork(symbol)
  const photo = memePhoto(symbol)
  const sizes = {
    sm: 'size-8 rounded-lg',
    md: 'size-10 rounded-xl',
    lg: 'size-14 rounded-2xl',
    xl: 'size-20 rounded-3xl',
  }
  const iconSizes = { sm: 18, md: 22, lg: 30, xl: 44 }
  return (
    <span
      className={`grid shrink-0 place-items-center overflow-hidden ring-1 ring-white/10 ${sizes[size]} ${round ? '!rounded-full' : ''}`}
      style={{ background: look.from }}
      aria-hidden
    >
      {photo ? (
        <MemeThumbnail src={photo} symbol={symbol} />
      ) : artwork ? (
        <span className={`relative grid place-items-center ${round ? 'size-4/5' : 'size-full'} ${symbol === '67' ? 'grid-cols-2 gap-0.5 px-1' : ''}`}>
          <img
            src={artwork[0]}
            alt=""
            loading="lazy"
            decoding="async"
            className={symbol === '67' ? 'w-full object-contain' : 'size-3/4 object-contain'}
          />
          {artwork[1] && (
            <img
              src={artwork[1]}
              alt=""
              loading="lazy"
              decoding="async"
              className={symbol === '67' ? 'w-full object-contain' : 'absolute bottom-px right-px size-[43%] rounded-full bg-ink-950/85 p-px object-contain'}
            />
          )}
        </span>
      ) : (
        <look.Icon size={round ? Math.round(iconSizes[size] * 0.8) : iconSizes[size]} stroke={2} className="text-white drop-shadow-[0_2px_4px_rgb(0_0_0/0.35)]" />
      )}
    </span>
  )
}

const photoFocus = {
  BUGGN: { objectPosition: '30% center' },
  CLAV: { objectPosition: '20% center' },
  FISH: { transform: 'scale(3)', transformOrigin: '82% 69%' },
  GAVIN: { objectPosition: 'center 25%' },
  GMORT: { transform: 'scale(1.9)', transformOrigin: 'center top' },
  LOCK: { objectPosition: '20% center' },
  MOG: { objectPosition: 'center 22%' },
  MUST: { objectPosition: 'center 80%' },
  NPC: { objectPosition: 'right center' },
  RWOJ: { objectPosition: 'center 85%' },
}

function MemeThumbnail({ src, symbol }) {
  return <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" style={photoFocus[symbol]} />
}

export function Aura({ value, className = '' }) {
  return (
    <span className={`num text-aura ${className}`}>
      {fmtAura(value)}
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

// Trader rank title (see lib/fun.js rankFor), e.g. "Diamond Hands".
export function RankBadge({ rank, size = 'sm' }) {
  if (!rank) return null
  return (
    <MemeTag icon={rank.Icon} size={size} title={rank.blurb}>
      {rank.title}
    </MemeTag>
  )
}

// Yellow → violet pill for any funny label.
export function MemeTag({ icon: Icon, size = 'sm', title, children }) {
  return (
    <span
      title={title}
      className={`meme-tag inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-medium ${
        size === 'xs' ? 'px-1.5 py-px text-[10px]' : 'px-2 py-0.5 text-xs'
      }`}
    >
      {Icon && <Icon size={size === 'xs' ? 11 : 13} className="text-meme-yellow" />}
      <span className="meme-text">{children}</span>
    </span>
  )
}

// A meme one-liner under a real number.
export function Quip({ children, className = '' }) {
  return <span className={`meme-text text-xs italic ${className}`}>{children}</span>
}
