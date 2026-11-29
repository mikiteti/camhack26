// Meme news from Know Your Meme (backend: GET /news, which reads its RSS feeds). Not tied to
// the exchange. Each story is its own card; clicking it opens a popup with the article text,
// and only the link at the bottom of the popup goes to Know Your Meme.
import { IconArrowUpRight, IconBook2, IconNews, IconPencil, IconPhotoOff, IconSparkles, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { timeAgo } from '../lib/format.js'
import { usePoll } from '../lib/hooks.js'
import { Card, Skeleton } from './ui.jsx'

const KINDS = {
  news: { label: 'News', Icon: IconNews },
  editorial: { label: 'Editorial', Icon: IconPencil },
  meme: { label: 'New meme', Icon: IconSparkles },
}
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'news', label: 'News' },
  { id: 'editorial', label: 'Editorials' },
  { id: 'meme', label: 'New memes' },
]

export function MemeNews() {
  const news = usePoll(() => api.news(40), 5 * 60_000)
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null) // story shown in the popup
  // Stories whose picture failed to load are dropped too (the backend only sends ones with a picture).
  const [broken, setBroken] = useState(() => new Set())
  const dropBroken = (id) => setBroken((b) => new Set(b).add(id))
  const items = news.data?.items.filter((n) => n.image && !broken.has(n.id) && (filter === 'all' || n.kind === filter))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter news">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition ${
              filter === f.id ? 'bg-accent text-ink-950 ring-accent' : 'bg-ink-800 text-ink-300 ring-ink-600 hover:text-ink-100'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!news.data && !news.error && (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className={`rounded-card ${i === 0 ? 'h-80 sm:col-span-2' : 'h-72'}`} />
          ))}
        </div>
      )}
      {news.error && !news.data && (
        <Card className="px-5 py-10 text-center text-sm text-ink-400">Couldn’t load the news. Trying again shortly.</Card>
      )}
      {items?.length === 0 && (
        <Card className="px-5 py-10 text-center text-sm text-ink-400">
          {filter === 'all' ? 'No stories yet. Know Your Meme might be having a slow day.' : 'Nothing in this section right now.'}
        </Card>
      )}

      {items?.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {items.map((n, i) => (
            <StoryCard key={n.id} n={n} lead={i === 0} onOpen={() => setOpen(n)} onBroken={() => dropBroken(n.id)} />
          ))}
        </div>
      )}

      {news.data && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-400">
          <IconBook2 size={14} /> Stories from Know Your Meme. Open a story to read more and find the link to the full article.
        </p>
      )}

      {open && <StoryDetails n={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Meta({ n }) {
  const kind = KINDS[n.kind] ?? KINDS.news
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-400">
      <span className="inline-flex items-center gap-1 font-mono font-medium uppercase tracking-wider text-ink-300">
        <kind.Icon size={12} /> {kind.label}
      </span>
      <span>·</span>
      <time dateTime={n.publishedAt} title={new Date(n.publishedAt).toLocaleString('en-GB')}>
        {timeAgo(n.publishedAt)}
      </time>
      {n.author && (
        <>
          <span>·</span>
          <span>by {n.author}</span>
        </>
      )}
    </div>
  )
}

function Thumb({ src, className, onBroken }) {
  const [broken, setBroken] = useState(false)
  if (!src || broken) {
    return (
      <div className={`grid place-items-center bg-ink-800 text-ink-600 ${className}`}>
        <IconPhotoOff size={22} aria-hidden />
      </div>
    )
  }
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => (onBroken ? onBroken() : setBroken(true))} className={`object-cover ${className}`} />
}

// One story as a card. The whole card opens the popup; nothing here leaves the site.
function StoryCard({ n, lead, onOpen, onBroken }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className={`group flex cursor-pointer flex-col overflow-hidden rounded-card bg-ink-900/80 text-left ring-1 ring-ink-700 transition hover:-translate-y-0.5 hover:ring-accent/50 ${
        lead ? 'sm:col-span-2' : ''
      }`}
    >
      <Thumb src={n.image} onBroken={onBroken} className={`w-full ${lead ? 'aspect-[2/1]' : 'aspect-video'}`} />
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <Meta n={n} />
        <h3 className={`mt-2 font-semibold leading-snug tracking-tight text-balance ${lead ? 'text-xl sm:text-2xl' : 'text-base'}`}>{n.title}</h3>
        {n.summary && <p className={`mt-2 text-sm text-ink-300 ${lead ? 'line-clamp-3' : 'line-clamp-2'}`}>{n.summary}</p>}
        <span className="mt-auto pt-3 text-xs font-medium text-accent">Read more</span>
      </div>
    </button>
  )
}

// The opened story: picture, article text and, at the bottom, the only link to Know Your Meme.
function StoryDetails({ n, onClose }) {
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden' // the page behind doesn't scroll
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])
  const body = n.body?.length ? n.body : [n.summary].filter(Boolean)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-ink-950/80 backdrop-blur-sm" onClick={onClose} />
      <article
        role="dialog"
        aria-modal="true"
        aria-labelledby="story-title"
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl animate-pop-in flex-col overflow-hidden rounded-3xl bg-ink-900 ring-1 ring-ink-700"
      >
        <button
          ref={closeRef}
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 grid size-9 cursor-pointer place-items-center rounded-full bg-ink-950/70 text-ink-100 backdrop-blur hover:bg-ink-950"
        >
          <IconX size={18} />
        </button>
        <div className="overflow-y-auto">
          {n.image && <Thumb src={n.image} className="max-h-80 w-full" />}
          <div className="p-5 sm:p-7">
            <Meta n={n} />
            <h2 id="story-title" className="mt-2 text-2xl font-semibold leading-snug tracking-tight text-balance">
              {n.title}
            </h2>
            <div className="mt-4 space-y-3 text-[15px] leading-relaxed text-ink-300">
              {body.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-800 px-5 py-4 sm:px-7">
          <span className="text-xs text-ink-400">Source: Know Your Meme</span>
          <a
            href={n.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-medium text-ink-950 transition hover:brightness-110"
          >
            Read the full article <IconArrowUpRight size={16} />
          </a>
        </footer>
      </article>
    </div>
  )
}
