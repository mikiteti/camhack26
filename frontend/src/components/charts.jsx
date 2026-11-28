import { IconPlayerPlayFilled, IconPlayerStopFilled } from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fmtPrice } from '../lib/format.js'

const UP = 'var(--color-up)'
const DOWN = 'var(--color-down)'
const FLAT = 'var(--color-ink-400)'

// History has one point per trade. Add a final point at "now" with the current
// price so the line always reaches the right edge.
export function withNow(points, currentPrice) {
  if (!points?.length) return currentPrice != null ? [{ price: currentPrice, time: new Date().toISOString() }] : []
  const last = points[points.length - 1]
  const now = new Date().toISOString()
  return [...points, { price: currentPrice ?? last.price, time: now }]
}

function trendColor(points) {
  if (points.length < 2) return FLAT
  const d = points[points.length - 1].price - points[0].price
  return d > 0 ? UP : d < 0 ? DOWN : FLAT
}

// `domain` ({ t0, t1, lo, hi }) pins the axes instead of fitting them to `points`.
function project(points, w, h, pad = { t: 0, r: 0, b: 0, l: 0 }, domain = null) {
  const ts = points.map((p) => new Date(p.time).getTime())
  const ps = points.map((p) => p.price)
  let t0 = domain?.t0 ?? Math.min(...ts)
  let t1 = domain?.t1 ?? Math.max(...ts)
  let lo = domain?.lo ?? Math.min(...ps)
  let hi = domain?.hi ?? Math.max(...ps)
  if (t1 === t0) t0 = t1 - 1
  if (hi === lo) {
    hi += hi * 0.02 || 1
    lo -= lo * 0.02 || 1
  }
  const x = (t) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r)
  const y = (p) => pad.t + (1 - (p - lo) / (hi - lo)) * (h - pad.t - pad.b)
  const xy = points.map((p, i) => [x(ts[i]), y(p.price)])
  return { xy, x, y, t0, t1, lo, hi, ts }
}

// Step-free smooth-ish path: straight segments look truer for trade-by-trade data.
const toPath = (xy) => xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')

export function Sparkline({ points, className = 'h-9 w-24' }) {
  const W = 96
  const H = 36
  // No trades yet (or a perfectly flat price): a dashed line, not a filled bar.
  if (!points || points.length < 2 || points.every((p) => p.price === points[0].price)) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden>
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke={FLAT} strokeWidth="1.5" strokeDasharray="3 3" />
      </svg>
    )
  }
  const { xy } = project(points, W, H, { t: 3, r: 2, b: 3, l: 2 })
  const color = trendColor(points)
  const line = toPath(xy)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} preserveAspectRatio="none" aria-hidden>
      <path d={`${line}L${xy.at(-1)[0]},${H}L${xy[0][0]},${H}Z`} fill={color} fillOpacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

const timeFmt = (range) =>
  new Intl.DateTimeFormat('en-GB', range === '1h' || range === '24h'
    ? { hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// ---------- timelapse ----------

const HOUR = 3_600_000

// Plays a chart's whole history: the axes are fixed to the final ALL view from the first frame,
// and the line is drawn from left to right. The tip glides along the line between data points
// (it is interpolated every frame), so it never jumps when a new point comes in.
// `loadAll` returns all points; `onDone` runs at the end (e.g. switch the range to ALL).
// Returns { playing, points, end, domain, start, stop }; `points` is what to draw right now.
export function useTimelapse(loadAll, onDone, durationMs = 7000) {
  const [frame, setFrame] = useState(null) // { points, end, domain } while playing
  const raf = useRef(0)
  const run = useRef(0) // bumping this cancels whatever is playing
  const done = useRef(onDone)
  done.current = onDone

  const stop = useCallback(() => {
    run.current++
    cancelAnimationFrame(raf.current)
    setFrame(null)
  }, [])

  const start = useCallback(async () => {
    const me = ++run.current
    cancelAnimationFrame(raf.current)
    setFrame({ points: null, end: null, domain: null })
    let all
    try {
      all = await loadAll()
    } catch {
      if (run.current === me) setFrame(null)
      return
    }
    if (run.current !== me) return
    if (!all || all.length < 2) {
      setFrame(null)
      done.current?.()
      return
    }
    const ts = all.map((p) => new Date(p.time).getTime())
    const ps = all.map((p) => p.price)
    const t0 = ts[0]
    const t1 = Math.max(ts.at(-1), t0 + 1)
    const domain = { t0, t1, lo: Math.min(...ps), hi: Math.max(...ps) }
    const begin = performance.now()
    let shown = 1 // points with ts <= the tip
    const tick = (now) => {
      if (run.current !== me) return
      const f = Math.min(1, (now - begin) / durationMs)
      const ease = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2 // ease in-out
      const end = t0 + (t1 - t0) * ease
      while (shown < ts.length && ts[shown] <= end) shown++
      const visible = all.slice(0, shown)
      if (shown < ts.length) {
        // the tip: where the line between the last shown point and the next one is right now
        const a = shown - 1
        const k = ts[shown] > ts[a] ? (end - ts[a]) / (ts[shown] - ts[a]) : 1
        visible.push({ price: ps[a] + (ps[shown] - ps[a]) * k, time: new Date(end).toISOString() })
      }
      setFrame({ points: visible, end, domain })
      if (f < 1) raf.current = requestAnimationFrame(tick)
      else {
        setFrame(null)
        done.current?.()
      }
    }
    raf.current = requestAnimationFrame(tick)
  }, [loadAll, durationMs])

  useEffect(() => () => {
    run.current++
    cancelAnimationFrame(raf.current)
  }, [])

  return {
    playing: !!frame,
    loading: !!frame && !frame.points,
    points: frame?.points ?? null,
    end: frame?.end ?? null,
    domain: frame?.domain ?? null,
    start,
    stop,
  }
}

// The ▶ button that sits next to the range buttons.
export function TimelapseButton({ timelapse }) {
  return (
    <button
      onClick={timelapse.playing ? timelapse.stop : timelapse.start}
      title={timelapse.playing ? 'Stop the timelapse' : 'Play the whole history as a timelapse'}
      aria-label={timelapse.playing ? 'Stop timelapse' : 'Play timelapse'}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition ${
        timelapse.playing ? 'bg-ink-100 text-ink-950' : 'text-ink-400 hover:text-ink-100'
      }`}
    >
      {timelapse.playing ? <IconPlayerStopFilled size={12} /> : <IconPlayerPlayFilled size={12} />}
      <span className="hidden sm:inline">Timelapse</span>
    </button>
  )
}

// Big interactive chart (stock prices, net worth). Hover/touch shows a crosshair.
// While a timelapse plays, pass `endTime` (ms, where the line has got to) and `domain` (the fixed axes):
// the time being played is shown above the tip.
export function PriceChart({ points, range, height = 320, format = fmtPrice, axisFormat = format, endTime = null, domain = null }) {
  const [wrapRef, width] = useWidth()
  const [hover, setHover] = useState(null)
  const pad = { t: 24, r: 64, b: 28, l: 8 }

  const model = useMemo(() => {
    if (!points?.length || !width) return null
    return project(points, width, height, pad, domain)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, width, height, domain])

  const color = points ? trendColor(points) : FLAT
  const fmt = timeFmt(endTime != null ? 'all' : range)
  const live = endTime == null

  const onMove = (e) => {
    if (!model) return
    const rect = e.currentTarget.getBoundingClientRect()
    const px = (e.touches?.[0]?.clientX ?? e.clientX) - rect.left
    let best = 0
    for (let i = 1; i < model.xy.length; i++) {
      if (Math.abs(model.xy[i][0] - px) < Math.abs(model.xy[best][0] - px)) best = i
    }
    setHover(best)
  }

  // The hovered point, if it still exists (a timelapse changes the points under the cursor).
  const hv = model && hover != null && hover < model.xy.length ? hover : null
  const gridYs = model ? [0, 0.25, 0.5, 0.75, 1].map((f) => model.lo + (model.hi - model.lo) * f) : []

  return (
    <div ref={wrapRef} className="relative w-full select-none" style={{ height }}>
      {model && (
        <svg
          width={width}
          height={height}
          className="block touch-none"
          onMouseMove={onMove}
          onTouchMove={onMove}
          onMouseLeave={() => setHover(null)}
          onTouchEnd={() => setHover(null)}
        >

          {gridYs.map((p) => (
            <g key={p}>
              <line x1={pad.l} x2={width - pad.r} y1={model.y(p)} y2={model.y(p)} stroke="rgb(149 186 149 / 0.08)" />
              <text x={width - pad.r + 8} y={model.y(p) + 4} className="num fill-ink-400 text-[10px]">
                {axisFormat(p)}
              </text>
            </g>
          ))}

          <path
            d={`${toPath(model.xy)}L${model.xy.at(-1)[0]},${height - pad.b}L${model.xy[0][0]},${height - pad.b}Z`}
            fill={color} fillOpacity="0.1"
          />
          <path d={toPath(model.xy)} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" />

          {/* live dot at the latest price */}
          <circle cx={model.xy.at(-1)[0]} cy={model.xy.at(-1)[1]} r="4" fill={color} />
          {live && (
            <circle cx={model.xy.at(-1)[0]} cy={model.xy.at(-1)[1]} r="9" fill={color} opacity="0.2" className="animate-pulse-dot" style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
          )}

          <text x={pad.l} y={height - 8} className="num fill-ink-400 text-[10px]">
            {fmt.format(model.t0)}
          </text>
          <text x={width - pad.r} y={height - 8} textAnchor="end" className="num fill-ink-400 text-[10px]">
            {live || domain ? 'now' : fmt.format(endTime)}
          </text>
          {!live && (
            <text
              x={Math.min(Math.max(model.xy.at(-1)[0], pad.l + 50), width - pad.r - 50)}
              y={pad.t - 10}
              textAnchor="middle"
              className="num fill-ink-200 text-[10px]"
            >
              {fmt.format(endTime)}
            </text>
          )}

          {hv != null && (
            <g pointerEvents="none">
              <line
                x1={model.xy[hv][0]}
                x2={model.xy[hv][0]}
                y1={pad.t}
                y2={height - pad.b}
                stroke="rgb(149 186 149 / 0.35)"
                strokeDasharray="3 3"
              />
              <circle cx={model.xy[hv][0]} cy={model.xy[hv][1]} r="5" fill="var(--color-ink-950)" stroke={color} strokeWidth="2" />
            </g>
          )}
        </svg>
      )}

      {model && hv != null && (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg bg-ink-800 px-2.5 py-1.5 text-center ring-1 ring-ink-600"
          style={{ left: Math.min(Math.max(model.xy[hv][0], 60), width - 60) }}
        >
          <div className="num text-sm font-semibold">{format(points[hv].price)}</div>
          <div className="num text-[10px] text-ink-400">
            {hv === points.length - 1 && live ? 'now' : fmt.format(new Date(points[hv].time))}
          </div>
        </div>
      )}
    </div>
  )
}
