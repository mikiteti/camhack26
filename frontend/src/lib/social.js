// Reaction set and quick messages for the friends feature.
// Reaction ids must match REACTIONS in backend/src/routes/social.js.
import { IconDiamond, IconEye, IconFlame, IconMoodHappy, IconRocket, IconSkull } from '@tabler/icons-react'

export const REACTIONS = [
  { id: 'rocket', label: 'Cheering you on', Icon: IconRocket },
  { id: 'fire', label: 'Good pick', Icon: IconFlame },
  { id: 'diamond', label: 'Holding on', Icon: IconDiamond },
  { id: 'laugh', label: 'LOL', Icon: IconMoodHappy },
  { id: 'skull', label: 'RIP', Icon: IconSkull },
  { id: 'eyes', label: 'Watching this', Icon: IconEye },
]

export const reactionById = Object.fromEntries(REACTIONS.map((r) => [r.id, r]))

// One-tap messages. Users can also type their own (max 140 characters).
export const QUICK_MESSAGES = [
  'I hope this one goes up',
  'Are you holding this one?',
  'What made you pick this one?',
  "I didn’t see that coming",
  'How did you spot this one?',
  'When are you planning to sell?',
]

export const MAX_MESSAGE = 140
