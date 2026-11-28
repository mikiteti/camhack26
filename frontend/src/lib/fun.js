// All the jokes live here: profit/loss one-liners, trader ranks, fake headlines,
// roast/toast replies and achievement badges. Real numbers are always shown next to these.
import {
  IconAnchor,
  IconArrowBigDownLine,
  IconArrowBigUpLine,
  IconBabyCarriage,
  IconButterfly,
  IconCrown,
  IconDiamond,
  IconDice5,
  IconFileText,
  IconFish,
  IconMoodSad,
  IconMoon,
  IconRobot,
  IconShoppingBag,
  IconSkull,
  IconUser,
} from '@tabler/icons-react'

// Stable "random" pick, so a line doesn't change on every 5-second refresh.
export function pick(list, seed) {
  const h = [...String(seed)].reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) >>> 0, 7)
  return list[h % list.length]
}
const hourKey = () => new Date().toISOString().slice(0, 13)

// ---------- 1. commentary ----------

// One-liner for a profit/loss percentage.
export function pnlQuip(pct) {
  if (pct >= 100) return 'Generational wealth (in aura)'
  if (pct >= 40) return 'Certified genius'
  if (pct >= 15) return 'Up only'
  if (pct >= 3) return 'Quietly winning'
  if (pct > -3) return 'Basically flat. Very NPC.'
  if (pct > -15) return 'Just a dip. Probably.'
  if (pct > -40) return 'Zoom out. Further.'
  if (pct > -70) return "It's a long-term hold now"
  return 'Down bad. Like, really bad.'
}

// Verdict on how spread out your holdings are. effective = 1 / Σ(weight²).
export function diversityQuip(effective, count, biggest) {
  if (count <= 1) return 'All eggs, one basket'
  if (biggest && biggest.pct >= 0.8) return `All-in on ${biggest.label}. Bold.`
  if (effective < 2) return 'Basically a one-meme portfolio'
  if (effective < 4) return 'Lightly diversified. Lightly.'
  if (effective < 8) return 'Diversified king'
  return 'Index fund energy'
}

export const LOW_AURA = 1000
export const lowAuraQuip = 'Your aura is in critical condition'

// Price-impact meter labels in the trade ticket.
export const IMPACT_LABELS = { low: 'Barely a ripple', medium: 'Making waves', high: 'You ARE the market now' }

export const EMPTY = {
  holdings: 'No bags. No pain. No gain.',
  rugged: "No one's down bad. Yet.",
  mooning: "Nothing's pumping. Be the catalyst.",
  notListed: 'This stock got rugged so hard it doesn’t exist.',
}

// ---------- 2. trader ranks ----------

const RANKS = {
  main: { title: 'Main Character', Icon: IconCrown, tone: 'gold', blurb: 'Up 50%+. The market revolves around you.' },
  bagholder: { title: 'Professional Bagholder', Icon: IconShoppingBag, tone: 'down', blurb: 'Down 50%+. Still holding. Respect?' },
  whale: { title: 'Whale', Icon: IconAnchor, tone: 'up', blurb: 'Up 15%+. Splashing around.' },
  degen: { title: 'Certified Degen', Icon: IconDice5, tone: 'hot', blurb: '50+ trades. Sleep is optional.' },
  diamond: { title: 'Diamond Hands', Icon: IconDiamond, tone: 'up', blurb: 'Buys, never sells.' },
  paper: { title: 'Paper Hands', Icon: IconFileText, tone: 'muted', blurb: 'Sells more than buys. Nervous?' },
  npc: { title: 'NPC Trader', Icon: IconRobot, tone: 'muted', blurb: 'Hasn’t traded yet. Repeats the same three lines.' },
  retail: { title: 'Retail Investor', Icon: IconUser, tone: 'muted', blurb: 'Just vibing.' },
}

// stats: { pnlPercent, buys, sells }
export function rankFor(stats) {
  if (!stats) return null
  const { pnlPercent = 0, buys = 0, sells = 0 } = stats
  const trades = buys + sells
  if (trades === 0) return RANKS.npc
  if (pnlPercent >= 50) return RANKS.main
  if (pnlPercent <= -50) return RANKS.bagholder
  if (pnlPercent >= 15) return RANKS.whale
  if (trades >= 50) return RANKS.degen
  if (sells === 0 && buys >= 3) return RANKS.diamond
  if (sells > buys * 1.5) return RANKS.paper
  return RANKS.retail
}

// Extra titles on the friends board, given everyone's stats.
export function boardTitles(board) {
  const titles = {}
  const add = (username, t) => (titles[username] ??= []).push(t)
  if (board.length >= 2) {
    const loser = board.reduce((a, b) => (b.pnlPercent < a.pnlPercent ? b : a))
    if (loser.pnlPercent < 0) add(loser.username, 'Biggest Loser')
    const paper = board.reduce((a, b) => (b.sells > a.sells ? b : a))
    if (paper.sells > 0) add(paper.username, 'Most Paper Hands')
  }
  for (const p of board) if (p.buys > 0 && p.sells === 0) add(p.username, 'Never Sells')
  return titles
}

// ---------- 4. breaking news ----------

const UP = [
  'BREAKING: ${S} up {A}, analysts blame vibes',
  '${S} rips {A}; local man claims he "called it"',
  'Experts baffled as ${S} moons {A}',
  '${S} {P}: your cousin is now insufferable',
  '${S} pumps {A} after someone tweeted a single emoji',
]
const DOWN = [
  '${S} down {A}; holders are "zooming out"',
  '${S} {P}: it’s a long-term hold now',
  'BREAKING: ${S} bagholders form support group',
  '${S} slides {A}, blames the economy',
  '${S} {P}. Someone check on the bagholders.',
]
const SPECIAL = {
  WIFI: { down: 'WIFI crashes {A} after someone opened Netflix', up: 'WIFI up {A}: router finally restarted' },
  HONK: { up: 'HONK up {A}, analysts blame geese', down: 'HONK {P}: geese temporarily at peace' },
  SKBDI: { up: 'Local man buys top of SKBDI, refuses to elaborate', down: 'SKBDI {P}; nobody over 25 noticed' },
  GRSS: { up: 'GRSS up {A} as people finally go outside', down: 'GRSS {P}: everyone back indoors' },
  DOOM: { up: 'DOOM up {A}. This is fine.', down: 'DOOM {P}: apocalypse postponed' },
  MNDAY: { up: 'MNDAY up {A}. It is, presumably, Monday.', down: 'MNDAY {P}: weekend sentiment detected' },
}
const GENERIC = [
  'Market open. Bell rings. Nobody cares.',
  'Regulators confirm they have no idea what this is',
  'Fees cut to 0.1%. Your losses remain your own.',
  'Aura has no real value, experts remind everyone, again',
  'Study finds 9 in 10 traders "just had a feeling"',
]

const fmtP = (p) => `${p > 0 ? '+' : ''}${p.toFixed(1)}%` // signed, for standalone numbers
const fmtA = (p) => `${Math.abs(p).toFixed(1)}%` // unsigned, after "up"/"down"/"crashes"…

// A handful of headlines from today's biggest movers, plus a generic one.
export function headlines(stocks, count = 6) {
  if (!stocks?.length) return []
  const key = hourKey()
  const movers = [...stocks]
    .filter((s) => Math.abs(s.changePercent24h) >= 0.5)
    .sort((a, b) => Math.abs(b.changePercent24h) - Math.abs(a.changePercent24h))
    .slice(0, count)
  const lines = movers.map((s) => {
    const dir = s.changePercent24h >= 0 ? 'up' : 'down'
    const template = SPECIAL[s.symbol]?.[dir] ?? pick(dir === 'up' ? UP : DOWN, s.symbol + key)
    return { id: `news-${s.symbol}`, symbol: s.symbol, text: template.replace('${S}', `${s.symbol}`).replace('{P}', fmtP(s.changePercent24h)).replace('{A}', fmtA(s.changePercent24h)) }
  })
  lines.push({ id: 'news-generic', text: pick(GENERIC, key) })
  return lines
}

// ---------- social: roast or toast ----------

const TOAST_BUY = ['Bought ${S}? Visionary.', '${N} to the moon, I trust you', 'Early on ${S}. Legend behaviour.', 'Diamond hands on ${S}, I believe']
const ROAST_BUY = ['Bought ${S} at the top? Bold.', '${S}? Who hurt you?', 'Exit liquidity on ${S}, thank you for your service', 'Bro bought ${S} with his whole chest']
const TOAST_SELL = ['Took profits on ${S}. Respect.', 'Sold ${S} like a pro', 'Smart exit on ${S}']
const ROAST_SELL = ['Sold ${S}? Paper hands detected', 'Panic-sold ${S}. Classic.', 'You’ll regret selling ${S} tomorrow']
const ROAST_SPECIAL = {
  GRSS: 'Bought GRSS? Touch grass, literally.',
  NPC: 'Buying NPC is the most NPC move possible',
  ZZZ: 'Bought ZZZ? Same energy as your 9am lectures',
  BROKE: 'BROKE? You’re living the brand',
  SKBDI: 'SKBDI? Ask your little brother first',
  OVRTH: 'Bought OVRTH. Overthinking it already?',
}

export function roastsAndToasts({ symbol, name, side, id }) {
  const fill = (t) => t.replace('${S}', `${symbol}`).replace('${N}', name)
  const seed = `${symbol}${id}`
  const toasts = side === 'buy' ? TOAST_BUY : TOAST_SELL
  const roasts = side === 'buy' ? ROAST_BUY : ROAST_SELL
  const roast1 = side === 'buy' && ROAST_SPECIAL[symbol] ? ROAST_SPECIAL[symbol] : fill(pick(roasts, seed))
  return {
    toasts: [fill(pick(toasts, seed)), fill(pick(toasts, seed + 'x'))].filter((v, i, a) => a.indexOf(v) === i),
    roasts: [roast1, fill(pick(roasts, seed + 'y'))].filter((v, i, a) => a.indexOf(v) === i),
  }
}

// ---------- social: achievements ----------
// Ids must match ACHIEVEMENT_IDS in backend/src/routes/social.js.

// Badges. `desc` is the one-line summary (tooltips); `meaning` and `how` fill the badge
// details popup. `ongoing` badges only stay while the condition is still true.
export const ACHIEVEMENTS = {
  first_trade: {
    label: "Baby's first trade",
    desc: 'Made a first trade',
    meaning: 'The start of a beautiful, financially questionable journey.',
    how: 'Pump or dump any meme for the first time.',
    Icon: IconBabyCarriage,
  },
  whale: {
    label: 'Whale',
    desc: 'Traded Â25,000+ in one go',
    meaning: 'This trader moves markets. Everyone else feels the splash.',
    how: 'Pump or dump Â25,000 or more of a meme in a single trade.',
    Icon: IconFish,
  },
  bought_top: {
    label: 'Bought the top',
    desc: 'Bought near the high, then it fell 10%',
    meaning: 'Perfect timing, just pointed the wrong way.',
    how: 'Pump a meme when it’s within 3% of its highest price that day, then watch it drop 10% or more over the next 24 hours.',
    Icon: IconArrowBigUpLine,
  },
  sold_bottom: {
    label: 'Sold the bottom',
    desc: 'Sold near the low, then it rose 10%',
    meaning: 'Panicked at the exact worst moment. Respect.',
    how: 'Dump a meme when it’s within 3% of its lowest price that day, then watch it climb 10% or more over the next 24 hours.',
    Icon: IconArrowBigDownLine,
  },
  down_bad: {
    label: 'Down 90%, still holding',
    desc: 'Holding a meme worth 10% of what was paid',
    meaning: 'Loyalty or denial? Nobody can tell any more.',
    how: 'Keep holding a meme whose price has fallen to 10% or less of what you paid per share. Goes away if it recovers or you sell.',
    ongoing: true,
    Icon: IconMoodSad,
  },
  paper_hands: {
    label: 'Paper hands',
    desc: 'Sold within 5 minutes of buying',
    meaning: 'Commitment issues, but make it financial.',
    how: 'Dump a meme less than 5 minutes after pumping it.',
    Icon: IconFileText,
  },
  diamond_hands: {
    label: 'Diamond hands',
    desc: 'Held a meme untouched for a day',
    meaning: 'Unshakeable. Or just forgot the password.',
    how: 'Hold a meme for 24 hours without buying or selling any of it. Stays while you keep it untouched.',
    ongoing: true,
    Icon: IconDiamond,
  },
  night_owl: {
    label: '3am trader',
    desc: 'Traded between 3 and 4am',
    meaning: 'Nothing good happens at 3am. Except trades, apparently.',
    how: 'Make a trade between 3:00 and 3:59am UTC (UK winter time).',
    Icon: IconMoon,
  },
  grim_reaper: {
    label: 'Grim reaper',
    desc: 'Gave five RIP reactions',
    meaning: 'Has watched many portfolios die, and made sure their owners knew.',
    how: 'React with RIP to friends’ trades five times.',
    Icon: IconSkull,
  },
  social_butterfly: {
    label: 'Social butterfly',
    desc: 'Has three friends',
    meaning: 'Trading is better with witnesses.',
    how: 'Have three or more friends at the same time. Goes away if you drop below three.',
    ongoing: true,
    Icon: IconButterfly,
  },
}
