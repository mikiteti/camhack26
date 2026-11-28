// Visual identity for each meme stock: a Tabler icon plus a gradient.
// The backend has no images, so the frontend owns this lookup.
// Unknown symbols fall back to a generated look.
import {
  IconBarbell,
  IconBolt,
  IconCoin,
  IconDiamond,
  IconFish,
  IconFlame,
  IconGhost2,
  IconMeteor,
  IconMoodWink,
  IconPaw,
  IconPlanet,
  IconPlant,
  IconPokerChip,
  IconRobot,
  IconRocket,
  IconWifi,
} from '@tabler/icons-react'

const MEMES = {
  WIFI: { Icon: IconWifi, from: '#38bdf8', to: '#6366f1' }, // Wifi Reliability
  SHRK: { Icon: IconFish, from: '#22d3ee', to: '#0e7490' }, // Shark Panic Index
  SGMA: { Icon: IconBarbell, from: '#a8a29e', to: '#44403c' }, // Sigma grindset
  RIZZ: { Icon: IconMoodWink, from: '#f472b6', to: '#9333ea' }, // Rizz Futures
  OHIO: { Icon: IconGhost2, from: '#facc15', to: '#ea580c' }, // cursed events
  NPC: { Icon: IconRobot, from: '#94a3b8', to: '#475569' }, // NPC Energy
  GRSS: { Icon: IconPlant, from: '#4ade80', to: '#15803d' }, // Touch Grass ETF
  CTDG: { Icon: IconPaw, from: '#fb923c', to: '#b45309' }, // Cat vs Dog
}

const FALLBACK_ICONS = [IconRocket, IconDiamond, IconFlame, IconBolt, IconMeteor, IconPlanet, IconCoin, IconPokerChip]

export function memeLook(symbol = '') {
  if (MEMES[symbol]) return MEMES[symbol]
  const hash = [...symbol].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const hue = hash % 360
  return {
    Icon: FALLBACK_ICONS[hash % FALLBACK_ICONS.length],
    from: `hsl(${hue} 80% 60%)`,
    to: `hsl(${(hue + 50) % 360} 70% 35%)`,
  }
}
