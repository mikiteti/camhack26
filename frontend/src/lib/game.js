// Game copy: level titles and challenge messages. Numbers come from the backend (/api/game/*).

const LEVEL_TITLES = [
  'Lurker', // 1
  'Scroller', // 2
  'Reply Guy', // 3
  'Poster', // 4
  'Meme Dealer', // 5
  'Algorithm Whisperer', // 6
  'Terminally Online', // 7
  'Main Character', // 8
  'Final Boss of the Feed', // 9+
]

export const levelTitle = (level) => LEVEL_TITLES[Math.min(level, LEVEL_TITLES.length) - 1]

// Message sent by the "Challenge" button on the game leaderboard.
export function challengeMessage(me) {
  if (me?.brainrot) return `I scored ${me.brainrot.best}% on the Brainrot Test (${me.brainrot.title}). Your move.`
  return `I'm level ${me?.level ?? 1} on ÂuraFarm. Take the Brainrot Test and try to beat me.`
}

// Time until the next UTC midnight, e.g. "7h 12m".
export function untilTomorrow() {
  const now = new Date()
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  const mins = Math.max(0, Math.round((next - now.getTime()) / 60000))
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}
