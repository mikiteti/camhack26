// Net worth over time for one user (yours or anyone's), with the same ranges as the stock charts.
// Holdings are valued at what they'd sell for, so the line ends at the net worth shown above it.
import { IconChartLine } from '@tabler/icons-react'
import { useCallback, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtCompact, fmtSigned } from '../lib/format.js'
import { usePoll } from '../lib/hooks.js'
import { PriceChart, TimelapseButton, useTimelapse } from './charts.jsx'
import { Card, Change, ErrorNote, Skeleton, textFor } from './ui.jsx'

const RANGES = [
  { id: '1h', label: '1H', long: 'the last hour' },
  { id: '24h', label: '24H', long: 'the last 24 hours' },
  { id: '7d', label: '7D', long: 'the last 7 days' },
  { id: '30d', label: '30D', long: 'the last 30 days' },
  { id: 'all', label: 'ALL', long: 'all time' },
]

export function NetWorthChart({ username }) {
  const [range, setRange] = useState('24h')
  // Refetch when the range changes and every 15 s.
  const history = usePoll(
    () => api.netWorthHistory(username, range).then((d) => d.points.map((p) => ({ price: p.value, time: p.time }))),
    15000,
    [username, range],
  )
  // Timelapse: replay the whole history, then land on ALL. Any range button stops it.
  const loadAll = useCallback(
    () => api.netWorthHistory(username, 'all').then((d) => d.points.map((p) => ({ price: p.value, time: p.time }))),
    [username],
  )
  const timelapse = useTimelapse(loadAll, () => setRange('all'))
  const points = timelapse.points ?? history.data
  const change = points?.length > 1 ? points.at(-1).price - points[0].price : 0
  const changePct = points?.length > 1 && points[0].price ? (change / points[0].price) * 100 : 0

  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-400">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider">
            <IconChartLine size={14} /> Net worth
          </span>
          {points && (
            <span>
              <span className={`num font-medium ${textFor(change)}`}>{fmtSigned(change)}</span> <Change pct={changePct} className="text-sm" /> in{' '}
              {timelapse.playing ? 'all time, timelapse' : RANGES.find((r) => r.id === range).long}
            </span>
          )}
        </div>
        <div className="flex rounded-full bg-ink-800 p-0.5 ring-1 ring-ink-700">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                timelapse.stop()
                setRange(r.id)
              }}
              className={`num cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                range === r.id && !timelapse.playing ? 'bg-ink-100 text-ink-950' : 'text-ink-400 hover:text-ink-100'
              }`}
            >
              {r.label}
            </button>
          ))}
          <TimelapseButton timelapse={timelapse} />
        </div>
      </div>
      {history.error && !points ? (
        <ErrorNote>Couldn’t load net worth history: {history.error.message}</ErrorNote>
      ) : points ? (
        <PriceChart points={points} range={range} height={240} format={fmtAura} axisFormat={fmtCompact} endTime={timelapse.end} domain={timelapse.domain} color={timelapse.color} />
      ) : (
        <Skeleton className="h-60" />
      )}
    </Card>
  )
}
