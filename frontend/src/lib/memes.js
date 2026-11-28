// Visual identity for each meme stock. The backend has no images, so the frontend
// owns this lookup. Unknown symbols fall back to a generated look.

const MEMES = {
  WIFI: { emoji: '📶', from: '#38bdf8', to: '#6366f1' },
  SHRK: { emoji: '🦈', from: '#22d3ee', to: '#0e7490' },
  SGMA: { emoji: '🗿', from: '#a8a29e', to: '#44403c' },
  RIZZ: { emoji: '😏', from: '#f472b6', to: '#9333ea' },
  OHIO: { emoji: '🌽', from: '#facc15', to: '#ea580c' },
  NPC: { emoji: '🤖', from: '#94a3b8', to: '#475569' },
  GRSS: { emoji: '🌱', from: '#4ade80', to: '#15803d' },
  CTDG: { emoji: '🐱', from: '#fb923c', to: '#b45309' },
}

const FALLBACK_EMOJI = ['🚀', '💎', '🔥', '🐸', '👀', '🍌', '🧃', '🦆']

export function memeLook(symbol = '') {
  if (MEMES[symbol]) return MEMES[symbol]
  const hash = [...symbol].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const hue = hash % 360
  return {
    emoji: FALLBACK_EMOJI[hash % FALLBACK_EMOJI.length],
    from: `hsl(${hue} 80% 60%)`,
    to: `hsl(${(hue + 50) % 360} 70% 35%)`,
  }
}
