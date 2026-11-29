// Meme news from Know Your Meme: what's going on in meme culture, not on the exchange. #/news
import { MemeNews } from '../components/MemeNews.jsx'

export function NewsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Meme news</h1>
        <p className="mt-1 text-sm text-ink-400">What’s happening in meme culture right now, from Know Your Meme.</p>
      </header>
      <MemeNews />
    </div>
  )
}
