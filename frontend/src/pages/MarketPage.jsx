import { IconRocket, IconSparkles } from '@tabler/icons-react'
import { href } from '../lib/hooks.js'
import { useStocks, useStore } from '../lib/store.jsx'
import {
  FeaturedCarousel,
  MarketList,
  MemeOfTheDay,
  Movers,
  StatsStrip,
  useHistories,
} from '../components/market.jsx'
import { withNow } from '../components/charts.jsx'
import { Button, ErrorNote, SectionTitle } from '../components/ui.jsx'
import { fmtAura } from '../lib/format.js'

export function MarketPage() {
  const { user, aura, openAuth } = useStore()
  const { stocks, stocksError } = useStocks()
  // Meme of the day = today's biggest absolute mover (ties → highest price).
  const motd = stocks
    ? [...stocks].sort(
        (a, b) => Math.abs(b.changePercent24h) - Math.abs(a.changePercent24h) || b.price - a.price,
      )[0]
    : null
  // Each section loads chart data only for the stocks it shows (see useHistories).
  const motdHistory = useHistories(motd ? [motd.symbol] : [])

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6">
      {stocksError && (
        <ErrorNote>
          We couldn’t load the market. Please try again in a moment.
        </ErrorNote>
      )}

      {/* Hero row: meme of the day + intro */}
      <section className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <MemeOfTheDay stock={motd} points={motd && withNow(motdHistory?.[motd.symbol], motd.price)} />
        <div className="flex flex-col justify-between gap-6 rounded-card bg-ink-900 p-6 ring-1 ring-ink-700 sm:p-8">
          <div>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-balance">
              Pump and dump <span className="text-accent">meme shares</span>
            </h1>
            <p className="mt-3 text-ink-300">
              Trades use aura. Pumping (buying) raises a meme’s share price, and dumping (selling) lowers it.
            </p>
          </div>
          {user ? (
            <div className="space-y-3">
              <div className="rounded-2xl bg-aura/10 p-4 ring-1 ring-aura/25">
                <div className="text-xs text-ink-400">Aura balance</div>
                <div className="num mt-1 text-2xl font-semibold text-aura">
                  <IconSparkles size={22} className="inline -mt-1" /> {fmtAura(aura)}
                </div>
              </div>
              <a href={href.list} className="block">
                <Button variant="secondary" className="w-full">
                  <IconRocket size={16} /> List your own meme
                </Button>
              </a>
            </div>
          ) : (
            <div className="space-y-2">
              <Button className="w-full py-3" onClick={() => openAuth('register')}>
                Sign up for Â100,000
              </Button>
              <p className="text-center text-xs text-ink-400">Aura has no cash value.</p>
            </div>
          )}
        </div>
      </section>

      <StatsStrip stocks={stocks} />

      <section>
        <SectionTitle>Biggest price swings</SectionTitle>
        <FeaturedCarousel stocks={stocks} />
      </section>

      <Movers stocks={stocks} />

      <MarketList stocks={stocks} />
    </div>
  )
}
