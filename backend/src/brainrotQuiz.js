// The Brainrot Test: self-assessment questions, no right answers. Each option scores 0-3
// (0 = touches grass, 3 = terminally online). The score is the share of the maximum, 0-100.
// Points never leave the server; the client only sees the text.

export const QUESTIONS = [
  { id: 'grass', text: 'When did you last touch actual grass?', options: [['Today', 0], ['This week', 1], ['This month', 2], ['Grass is a myth', 3]] },
  { id: 'screen', text: 'Your average daily screen time last week:', options: [['Under 2 hours', 0], ['2-4 hours', 1], ['4-8 hours', 2], ['My phone stopped reporting it', 3]] },
  { id: 'sound', text: 'You hear a catchy sound. First thought:', options: [['Nice tune', 0], ["What's that from?", 1], ["It's in my head forever now", 2], ['I already made three videos with it', 3]] },
  { id: 'good', text: 'How do you describe something really good?', options: [['Very good', 0], ['Great', 1], ['Fire', 2], ['Absolutely bussin, no cap', 3]] },
  { id: 'camera', text: 'Your camera roll is mostly:', options: [['Friends and family', 0], ['Food and pets', 1], ['Screenshots of memes', 2], ['Screenshots of screenshots', 3]] },
  { id: 'story', text: 'A friend tells you a long story. You:', options: [['Listen to all of it', 0], ['Listen and react', 1], ['Wait for the punchline', 2], ['Ask for the TL;DR', 3]] },
  { id: 'tabs', text: 'How many browser tabs are open right now?', options: [['Under 5', 0], ['5-15', 1], ['16-50', 2], ['I have tab groups of tab groups', 3]] },
  { id: 'entrance', text: 'Someone walks into a room confidently. You think:', options: [['Nice', 0], ['Good for them', 1], ['Main character energy', 2], ['+1000 aura', 3]] },
  { id: 'learn', text: 'Favourite way to learn something new:', options: [['A book', 0], ['An article', 1], ['A 10-minute video', 2], ['A 15-second clip at 2x speed', 3]] },
  { id: 'sleep', text: 'Your sleep schedule is:', options: [['Consistent', 0], ['Mostly fine', 1], ['Decided by the algorithm', 2], ['What schedule?', 3]] },
  { id: 'reply', text: 'How do you reply to a long message?', options: [['Thoughtfully', 0], ['Briefly', 1], ['With a GIF', 2], ['With a single "real"', 3]] },
  { id: 'odd', text: 'Something slightly odd happens in public. You:', options: [['Think "huh"', 0], ['Think "that\'s weird"', 1], ['Say "only in Ohio"', 2], ['Narrate it like a nature documentary', 3]] },
  { id: 'notifs', text: 'Your relationship with notifications:', options: [['Mostly off', 0], ['Muted, checked sometimes', 1], ['On for everything', 2], ['I feel them before they arrive', 3]] },
  { id: 'lunch', text: 'Pick a lunch:', options: [['A salad', 0], ['A sandwich', 1], ["Whatever's quickest", 2], ['An energy drink and vibes', 3]] },
  { id: 'film', text: 'When did you last watch a whole film without checking your phone?', options: [['This week', 0], ['This month', 1], ['This year', 2], ['Films have a runtime??', 3]] },
  { id: 'brain', text: 'Be honest: how is your attention span?', options: [['Solid', 0], ['Fine with coffee', 1], ['Wait, what was the question?', 2], ['Subway Surfers must play beside everything', 3]] },
]

export const QUIZ_LENGTH = 10
const BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]))

// What the client sees: no points.
export function publicQuestion(q) {
  return { id: q.id, text: q.text, options: q.options.map(([text], i) => ({ id: i, text })) }
}

// A random set of QUIZ_LENGTH questions.
export function drawQuestions() {
  const pool = [...QUESTIONS]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, QUIZ_LENGTH).map(publicQuestion)
}

// answers: { questionId: optionIndex }. Needs at least 8 valid, distinct answers.
export function scoreAnswers(answers) {
  if (!answers || typeof answers !== 'object') return null
  let points = 0
  let count = 0
  for (const [qid, opt] of Object.entries(answers)) {
    const q = BY_ID[qid]
    const option = q?.options[Number(opt)]
    if (!option) return null
    points += option[1]
    count++
  }
  if (count < 8) return null
  return Math.round((points / (count * 3)) * 100)
}

export function titleFor(score) {
  if (score < 20) return { title: 'Touch-Grass Certified', blurb: 'Fully offline. Suspiciously healthy.' }
  if (score < 40) return { title: 'Casual Scroller', blurb: 'You can still put the phone down. Mostly.' }
  if (score < 60) return { title: 'Chronically Online', blurb: 'The algorithm knows your name.' }
  if (score < 80) return { title: 'Brainrot Enjoyer', blurb: 'Fluent in memes. Attention span optional.' }
  return { title: 'Terminally Brainrotted', blurb: 'Final boss of the feed. Please go outside.' }
}
