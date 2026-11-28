import { IconSparkles } from '@tabler/icons-react'
import { useStore } from '../lib/store.jsx'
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
  const { stocks, stocksError, user, aura, openAuth } = useStore()
  const { data: histories } = useHistories(stocks)

  // Meme of the day = today's biggest absolute mover (ties → highest price).
  const motd = stocks
    ? [...stocks].sort(
        (a, b) => Math.abs(b.changePercent24h) - Math.abs(a.changePercent24h) || b.price - a.price,
      )[0]
    : null
  const withNowAll = histories && stocks
    ? Object.fromEntries(stocks.map((s) => [s.symbol, withNow(histories[s.symbol], s.price)]))
    : null

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6">
      {stocksError && (
        <ErrorNote>
          Can't reach the backend ({stocksError.message}). Is it running on localhost:3000?
        </ErrorNote>
      )}

      {/* Hero row: meme of the day + intro */}
      <section className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <MemeOfTheDay stock={motd} points={motd && withNowAll?.[motd.symbol]} />
        <div className="flex flex-col justify-between gap-6 rounded-card bg-ink-900 p-6 ring-1 ring-ink-700 sm:p-8">
          <div>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-balance">
              The stock market, <span className="text-accent">but for memes.</span>
            </h1>
            <p className="mt-3 text-ink-300">
              Trade internet culture with aura. Every buy pumps the price, every sell dumps it.
            </p>
          </div>
          {user ? (
            <div className="rounded-2xl bg-aura/10 p-4 ring-1 ring-aura/25">
              <div className="text-xs text-ink-400">Ready to spend</div>
              <div className="num mt-1 text-2xl font-semibold text-aura">
                <IconSparkles size={22} className="inline -mt-1" /> {fmtAura(aura)}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Button className="w-full py-3" onClick={() => openAuth('register')}>
                Get 1,000,000 free aura
              </Button>
              <p className="text-center text-xs text-ink-400">Play money. No real value. Pure vibes.</p>
            </div>
          )}
        </div>
      </section>

      <StatsStrip stocks={stocks} />

      <section>
        <SectionTitle>Trending memes</SectionTitle>
        <FeaturedCarousel stocks={stocks} histories={withNowAll} />
      </section>

      <Movers stocks={stocks} />

      <MarketList stocks={stocks} histories={histories} />
    </div>
  )
}
