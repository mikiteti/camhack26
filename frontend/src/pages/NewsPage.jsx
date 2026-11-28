// Meme news: celebrity mentions, viral clips and clips with meme potential, each tied to a
// real price move. #/news
import { MemeNews } from '../components/MemeNews.jsx'

export function NewsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Meme news</h1>
        <p className="mt-1 text-sm text-ink-400">
          What moved the market today: celebrity mentions, viral clips, cringe moments and memes that could blow up next.
        </p>
      </header>
      <MemeNews page />
    </div>
  )
}
