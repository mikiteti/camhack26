// Reaction set and quick messages for the friends feature.
// Reaction ids must match REACTIONS in backend/src/routes/social.js.
import { IconDiamond, IconEye, IconFlame, IconMoodHappy, IconRocket, IconSkull } from '@tabler/icons-react'

export const REACTIONS = [
  { id: 'rocket', label: 'To the moon', Icon: IconRocket },
  { id: 'fire', label: 'Hot pick', Icon: IconFlame },
  { id: 'diamond', label: 'Diamond hands', Icon: IconDiamond },
  { id: 'laugh', label: 'LOL', Icon: IconMoodHappy },
  { id: 'skull', label: 'RIP', Icon: IconSkull },
  { id: 'eyes', label: 'Watching this', Icon: IconEye },
]

export const reactionById = Object.fromEntries(REACTIONS.map((r) => [r.id, r]))

// One-tap messages. Users can also type their own (max 140 characters).
export const QUICK_MESSAGES = [
  'To the moon!',
  'Diamond hands',
  'Bold move',
  "You're cooked",
  'Teach me your ways',
  'Sell before it dumps',
]

export const MAX_MESSAGE = 140
