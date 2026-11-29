// Meme news (backend: GET /news): made-up stories built on real market data: celebrity mentions
// and viral clips behind price spikes, cringe moments behind drops, memes with "meme potential",
// whale trades, new listings, meme explainers and a daily market wrap. Each story opens in place
// to show the full text, a quote and the real numbers behind it.
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBook2,
  IconChartBar,
  IconChevronDown,
  IconFish,
  IconFlame,
  IconMicrophone2,
  IconMoodSad,
  IconMovie,
  IconNews,
  IconRocket,
  IconTelescope,
} from '@tabler/icons-react'
import { useState } from 'react'
import { api } from '../lib/api.js'
import { timeAgo } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { Card, Change, LiveDot, MemeAvatar, Skeleton } from './ui.jsx'

const KINDS = {
  celebrity: { label: 'Celebrity mention', Icon: IconMicrophone2 },
  clip: { label: 'Viral clip', Icon: IconMovie },
  potential: { label: 'Meme potential', Icon: IconTelescope },
  cringe: { label: 'Cringe alert', Icon: IconAlertTriangle },
  overexposed: { label: 'Overexposed', Icon: IconMoodSad },
  whale: { label: 'Whale alert', Icon: IconFish },
  listing: { label: 'New listing', Icon: IconRocket },
  spotlight: { label: 'Meme explained', Icon: IconBook2 },
  wrap: { label: 'Market wrap', Icon: IconChartBar },
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'celebrity', label: 'Celebs' },
  { id: 'clip', label: 'Clips' },
  { id: 'potential', label: 'Meme potential' },
  { id: 'bad', label: 'Bad news', kinds: ['cringe', 'overexposed'] },
  { id: 'market', label: 'Market', kinds: ['wrap', 'whale', 'listing'] },
  { id: 'spotlight', label: 'Explainers' },
]
const matches = (filter, kind) => {
  if (filter === 'all') return true
  const f = FILTERS.find((x) => x.id === filter)
  return f?.kinds ? f.kinds.includes(kind) : kind === filter
}

// `page`: the full News page (no inner scroll box, more stories, top story opened).
export function MemeNews({ page = false }) {
  const news = usePoll(() => api.news(page ? 40 : 12), 30_000, [page])
  const [filter, setFilter] = useState('all')
  const items = news.data?.items.filter((n) => matches(filter, n.kind))

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-800 px-5 py-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <IconNews size={20} className="text-accent" /> {page ? 'Latest stories' : 'Meme news'}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-800 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-ink-300">
            <LiveDot tone="down" /> Live
          </span>
        </h2>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter news">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition ${
                filter === f.id ? 'bg-accent text-ink-950 ring-accent' : 'bg-ink-800 text-ink-300 ring-ink-600 hover:text-ink-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`divide-y divide-ink-800 ${page ? '' : 'max-h-[26rem] overflow-y-auto'}`}>
        {!news.data && !news.error &&
          Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex gap-3 px-5 py-4">
              <Skeleton className="size-10 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        {news.error && <p className="px-5 py-8 text-center text-sm text-ink-400">Couldn’t load the news. Trying again shortly.</p>}
        {items?.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-ink-400">
            {filter === 'all' ? 'Quiet day. No meme has made the news yet.' : 'Nothing in this category right now.'}
          </p>
        )}
        {items?.map((n, i) => (
          <NewsItem key={n.id} n={n} defaultOpen={page && i === 0 && filter === 'all'} />
        ))}
      </div>
    </Card>
  )
}

function NewsItem({ n, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen)
  const kind = KINDS[n.kind] ?? KINDS.clip
  const hasMore = n.body?.length > 0
  const bodyId = `news-body-${n.id}`

  return (
    <article className={`transition ${open ? 'bg-ink-800/30' : 'hover:bg-ink-800/50'}`}>
      <button
        type="button"
        onClick={() => hasMore && setOpen(!open)}
        aria-expanded={hasMore ? open : undefined}
        aria-controls={hasMore ? bodyId : undefined}
        className={`flex w-full gap-3 px-5 py-4 text-left ${hasMore ? 'cursor-pointer' : 'cursor-default'}`}
      >
        <MemeAvatar symbol={n.symbol} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-400">
            <span className="inline-flex items-center gap-1 font-mono font-medium uppercase tracking-wider text-ink-300">
              {n.kind === 'potential' ? <IconFlame size={12} className="text-meme-yellow" /> : <kind.Icon size={12} />} {kind.label}
            </span>
            <span>·</span>
            <span>{n.source}</span>
            <span>·</span>
            <span>{timeAgo(n.at)}</span>
          </div>
          <h3 className="meme-text mt-1 font-medium leading-snug">{n.headline}</h3>
          <p className="mt-0.5 text-sm text-ink-300">{n.blurb}</p>
          {n.kind === 'potential' && <PotentialMeter value={n.potential} />}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <div className="text-sm font-semibold">{n.symbol}</div>
          {n.changePercent != null ? (
            <Change pct={n.changePercent} className="text-xs" />
          ) : n.kind === 'potential' ? (
            <span className="text-xs text-ink-400">not yet</span>
          ) : null}
          {hasMore && <IconChevronDown size={16} className={`mt-1 text-ink-400 transition ${open ? 'rotate-180' : ''}`} aria-hidden />}
        </div>
      </button>

      {open && hasMore && (
        <div id={bodyId} className="animate-pop-in px-5 pb-5 sm:pl-[4.25rem]">
          <div className="space-y-3 text-sm leading-relaxed text-ink-300">
            {n.body.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {n.quote && (
            <blockquote className="mt-4 border-l-2 border-accent/60 pl-3">
              <p className="meme-text text-sm italic">“{n.quote.text}”</p>
              <footer className="mt-1 text-xs text-ink-400">{n.quote.by}</footer>
            </blockquote>
          )}
          {n.stats?.length > 0 && (
            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {n.stats.map((s) => (
                <div key={s.label} className="rounded-xl bg-ink-900 px-3 py-2 ring-1 ring-ink-700">
                  <dt className="font-mono text-[10px] uppercase tracking-wider text-ink-400">{s.label}</dt>
                  <dd className="num mt-0.5 truncate text-sm text-ink-100" title={s.value}>
                    {s.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <a
            href={href.stock(n.symbol)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-sm font-medium text-ink-950 transition hover:brightness-110"
          >
            Trade {n.symbol} <IconArrowRight size={15} />
          </a>
        </div>
      )}
    </article>
  )
}

function PotentialMeter({ value }) {
  return (
    <div className="mt-2 flex items-center gap-2" aria-label={`Meme potential ${value}%`}>
      <div className="h-1.5 w-32 overflow-hidden rounded-full bg-ink-800">
        <div className="h-full rounded-full bg-meme-yellow" style={{ width: `${value}%` }} />
      </div>
      <span className="num text-xs text-ink-300">{value}% meme potential</span>
    </div>
  )
}
