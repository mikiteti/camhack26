// Meme news window (backend: GET /news): made-up stories behind real price moves, such as a
// celebrity mentioning a meme or a clip going viral, plus clips with "meme potential" that are
// busy but haven't moved yet.
import { IconAlertTriangle, IconFlame, IconMicrophone2, IconMoodSad, IconMovie, IconNews, IconTelescope } from '@tabler/icons-react'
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
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'celebrity', label: 'Celebs' },
  { id: 'clip', label: 'Clips' },
  { id: 'potential', label: 'Meme potential' },
  { id: 'bad', label: 'Bad news' },
]
const matches = (filter, kind) =>
  filter === 'all' || (filter === 'bad' ? kind === 'cringe' || kind === 'overexposed' : kind === filter)

// `page`: the full News page (no inner scroll box, more stories).
export function MemeNews({ page = false }) {
  const news = usePoll(() => api.news(page ? 30 : 12), 30_000, [page])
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
        {items?.map((n) => <NewsItem key={n.id} n={n} />)}
      </div>
    </Card>
  )
}

function NewsItem({ n }) {
  const kind = KINDS[n.kind] ?? KINDS.clip
  return (
    <a href={href.stock(n.symbol)} className="flex gap-3 px-5 py-4 transition hover:bg-ink-800/50">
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
      <div className="shrink-0 text-right">
        <div className="text-sm font-semibold">{n.symbol}</div>
        {n.changePercent != null ? <Change pct={n.changePercent} className="text-xs" /> : <span className="text-xs text-ink-400">not yet</span>}
      </div>
    </a>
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
