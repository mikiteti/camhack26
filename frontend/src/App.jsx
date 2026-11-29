import { useEffect } from 'react'
import { AuthModal } from './components/AuthModal.jsx'
import { TickerTape } from './components/market.jsx'
import { Navbar } from './components/Navbar.jsx'
import { useRoute } from './lib/hooks.js'
import { StoreProvider, useStocks } from './lib/store.jsx'
import { LeaderboardPage } from './pages/LeaderboardPage.jsx'
import { MarketPage } from './pages/MarketPage.jsx'
import { PortfolioPage, UserPage } from './pages/PortfolioPage.jsx'
import { SocialPage } from './components/social.jsx'
import { StockPage } from './pages/StockPage.jsx'
import { ProfilePage } from './pages/ProfilePage.jsx'
import { ListMemePage } from './pages/ListMemePage.jsx'
import { NewsPage } from './pages/NewsPage.jsx'

// The ticker reads prices itself, so a price refresh redraws the ticker, not the whole page.
function LiveTicker() {
  const { stocks } = useStocks()
  return <TickerTape stocks={stocks} />
}

function Shell() {
  const route = useRoute()

  useEffect(() => {
    window.scrollTo(0, 0)
    document.title =
      route.page === 'stock' ? `${route.symbol} · ÂuraFarm` : route.page === 'portfolio' ? 'Portfolio · ÂuraFarm' : route.page === 'user' ? `@${route.username} · ÂuraFarm` : route.page === 'leaderboard' ? 'Leaderboard · ÂuraFarm' : route.page === 'friends' ? 'Friends · ÂuraFarm' : route.page === 'profile' ? 'Profile · ÂuraFarm' : route.page === 'list' ? 'List a meme · ÂuraFarm' : route.page === 'news' ? 'Meme news · ÂuraFarm' : 'ÂuraFarm · Meme Exchange'
  }, [route.page, route.symbol, route.username])

  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <LiveTicker />
      <main className="flex-1">
        {route.page === 'stock' ? (
          <StockPage key={route.symbol} symbol={route.symbol} />
        ) : route.page === 'portfolio' ? (
          <PortfolioPage />
        ) : route.page === 'user' ? (
          <UserPage key={route.username} username={route.username} />
        ) : route.page === 'leaderboard' ? (
          <LeaderboardPage />
        ) : route.page === 'friends' ? (
          <SocialPage />
        ) : route.page === 'profile' ? (
          <ProfilePage />
        ) : route.page === 'list' ? (
          <ListMemePage />
        ) : route.page === 'news' ? (
          <NewsPage />
        ) : (
          <MarketPage />
        )}
      </main>
      <footer className="border-t border-ink-800">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-ink-400 sm:flex-row sm:px-6">
          <span>ÂuraFarm · CamHack 2026</span>
          <a href="/meme-artwork/credits.txt" className="hover:text-ink-100 hover:underline">Artwork credits</a>
          <span className="font-mono">Prices refresh every 5s</span>
        </div>
      </footer>
      <AuthModal />
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
