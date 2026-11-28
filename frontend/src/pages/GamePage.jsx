// Play: the game layer. Level + XP, daily reward and streak, the Brainrot Test,
// daily quests and a leaderboard to compete with friends.
import {
  IconBolt,
  IconBrain,
  IconCheck,
  IconDeviceGamepad2,
  IconFlame,
  IconGift,
  IconSwords,
  IconTargetArrow,
  IconTrophy,
} from '@tabler/icons-react'
import { useState } from 'react'
import { api } from '../lib/api.js'
import { challengeMessage, levelTitle, untilTomorrow } from '../lib/game.js'
import { href, usePoll } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { Confetti } from '../components/Confetti.jsx'
import { QuizModal, Ring } from '../components/game.jsx'
import { UserAvatar } from '../components/social.jsx'
import { Button, Card, ErrorNote, Quip, SectionTitle, Skeleton } from '../components/ui.jsx'

export function GamePage() {
  const { user, openAuth, game, setGame, setAura, refreshPortfolio } = useStore()
  const [quizOpen, setQuizOpen] = useState(false)
  const quests = usePoll(() => (user ? api.quests().then((d) => d.quests) : Promise.resolve(null)), 15000, [user?.id, game?.xp])
  const board = usePoll(() => (user ? api.gameLeaderboard().then((d) => d.leaderboard) : Promise.resolve(null)), 20000, [user?.id, game?.xp])

  if (user === undefined) return null
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <IconDeviceGamepad2 size={64} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">How brainrotted are you?</h1>
        <p className="mt-2 text-ink-300">Log in to take the Brainrot Test, level up and compete with your friends.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => openAuth('register')}>Sign up</Button>
          <Button variant="secondary" onClick={() => openAuth('login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
          <IconDeviceGamepad2 size={30} className="text-meme-violet" /> Play
        </h1>
        <p className="mt-1 text-sm text-ink-400">
          Earn XP by trading, reacting and roasting. <Quip className="text-sm">Find out how brainrotted you really are.</Quip>
        </p>
      </header>

      {/* level · daily reward · brainrot */}
      <div className="grid gap-4 lg:grid-cols-3">
        <LevelCard game={game} />
        <DailyCard game={game} setGame={setGame} setAura={setAura} refreshPortfolio={refreshPortfolio} />
        <BrainrotCard game={game} onStart={() => setQuizOpen(true)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <QuestList quests={quests} setGame={setGame} />
        <GameLeaderboard board={board} me={game} />
      </div>

      {quizOpen && (
        <QuizModal
          onClose={() => setQuizOpen(false)}
          onDone={() => {
            quests.refresh()
            board.refresh()
          }}
        />
      )}
    </div>
  )
}

// ---------- level ----------

function LevelCard({ game }) {
  if (!game) return <Skeleton className="h-52 rounded-card" />
  const b = game.breakdown
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-meme-violet/15 to-transparent" />
      <div className="relative flex items-center gap-4">
        <Ring value={game.levelXp / game.levelSize} size={88} stroke={8}>
          <span>
            <span className="block text-[10px] uppercase tracking-wider text-ink-400">Level</span>
            <span className="num block text-3xl font-semibold leading-none text-ink-100">{game.level}</span>
          </span>
        </Ring>
        <div className="min-w-0">
          <div className="meme-text text-xl font-semibold">{levelTitle(game.level)}</div>
          <div className="num mt-1 text-sm text-ink-300">
            {game.levelXp} / {game.levelSize} XP
          </div>
          <div className="text-xs text-ink-400">
            {game.levelSize - game.levelXp} XP to level {game.level + 1} · {levelTitle(game.level + 1)}
          </div>
        </div>
      </div>
      <div className="relative mt-4 grid grid-cols-3 gap-2 border-t border-ink-800 pt-3 text-xs">
        <Mini label="Trades" value={`${b.trades} · ${b.trades * 10} XP`} />
        <Mini label="Social" value={`${b.reactions * 2 + b.messages * 3} XP`} />
        <Mini label="Games" value={`${b.quizXp + b.dailyXp + b.questXp} XP`} />
      </div>
      <div className="relative mt-2 text-right font-mono text-[10px] uppercase tracking-wider text-ink-400">{game.xp} XP total</div>
    </Card>
  )
}

// ---------- daily reward + streak ----------

function DailyCard({ game, setGame, setAura, refreshPortfolio }) {
  const [busy, setBusy] = useState(false)
  const [reward, setReward] = useState(null)
  const [error, setError] = useState(null)
  if (!game) return <Skeleton className="h-52 rounded-card" />

  const claim = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await api.claimDaily()
      setReward({ ...res.reward, key: Date.now() })
      setGame(res.profile)
      setAura(res.aura)
      refreshPortfolio()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  // 7-day track: filled up to the current streak (wrapping each week).
  const streak = game.streak
  const filled = streak === 0 ? 0 : ((streak - 1) % 7) + 1
  const nextStreak = game.claimedToday ? streak + 1 : streak + 1
  const nextAura = 1000 * Math.min(nextStreak, 7)

  return (
    <Card className="relative overflow-hidden p-5">
      {reward && <Confetti key={reward.key} Icon={IconGift} />}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-meme-yellow/10 to-transparent" />
      <div className="relative">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wider text-ink-400">Daily reward</span>
          <span className="num inline-flex items-center gap-1 text-sm font-semibold text-meme-yellow">
            <IconFlame size={18} /> {streak}-day streak
          </span>
        </div>
        <div className="mt-4 flex gap-1.5">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex-1 text-center">
              <div
                className={`grid h-9 place-items-center rounded-lg text-xs ring-1 ${
                  i < filled ? 'bg-gradient-to-b from-meme-yellow/80 to-meme-violet/80 font-semibold text-ink-950 ring-transparent' : 'bg-ink-800 text-ink-400 ring-ink-700'
                }`}
              >
                {i < filled ? <IconCheck size={16} /> : <IconGift size={14} />}
              </div>
              <div className="mt-1 text-[10px] text-ink-400">D{i + 1}</div>
            </div>
          ))}
        </div>
        <div className="mt-4">
          {game.claimedToday ? (
            <div className="rounded-xl bg-ink-800/70 px-4 py-3 text-center text-sm ring-1 ring-ink-700">
              {reward ? (
                <span>
                  Claimed <span className="num font-semibold text-aura">+{reward.aura.toLocaleString("en-GB")} aura</span> and{' '}
                  <span className="num font-semibold text-meme-yellow">+{reward.xp} XP</span>
                </span>
              ) : (
                <span className="text-ink-300">Claimed today.</span>
              )}
              <div className="mt-0.5 text-xs text-ink-400">Next reward in {untilTomorrow()}. Don't break the streak.</div>
            </div>
          ) : (
            <Button className="w-full py-3" onClick={claim} disabled={busy}>
              <IconGift size={18} /> Claim {nextAura.toLocaleString("en-GB")} aura + XP
            </Button>
          )}
          {error && <p className="mt-2 text-xs text-down">{error}</p>}
        </div>
      </div>
    </Card>
  )
}

// ---------- brainrot test ----------

function BrainrotCard({ game, onStart }) {
  if (!game) return <Skeleton className="h-52 rounded-card" />
  const b = game.brainrot
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-meme-violet/15 to-transparent" />
      <div className="relative flex items-center gap-4">
        <Ring value={b ? b.best / 100 : 0} size={88} stroke={8}>
          {b ? (
            <span>
              <span className="num block text-2xl font-semibold leading-none text-ink-100">{b.best}%</span>
              <span className="text-[9px] uppercase tracking-wider text-ink-400">best</span>
            </span>
          ) : (
            <IconBrain size={32} className="text-ink-400" />
          )}
        </Ring>
        <div className="min-w-0">
          <span className="font-mono text-[11px] uppercase tracking-wider text-ink-400">Brainrot Test</span>
          {b ? (
            <>
              <div className="meme-text text-xl font-semibold">{b.title}</div>
              <div className="text-xs text-ink-400">
                {b.attempts} {b.attempts === 1 ? 'attempt' : 'attempts'} · last {b.last}%
              </div>
            </>
          ) : (
            <div className="meme-text text-xl font-semibold">How brainrotted are you?</div>
          )}
        </div>
      </div>
      <p className="relative mt-3 text-sm text-ink-300">10 honest questions. Your best score goes on the leaderboard.</p>
      <Button className="relative mt-4 w-full py-3" onClick={onStart}>
        <IconBrain size={18} /> {b ? 'Retake the test' : 'Take the test'}
        {!b?.takenToday && <span className="rounded-full bg-ink-950/20 px-2 text-xs">+XP</span>}
      </Button>
    </Card>
  )
}

// ---------- quests ----------

function QuestList({ quests, setGame }) {
  const [claiming, setClaiming] = useState(null)
  const [burst, setBurst] = useState(null)
  const [error, setError] = useState(null)
  const list = quests.data

  const claim = async (id) => {
    setClaiming(id)
    setError(null)
    try {
      const res = await api.claimQuest(id)
      setGame(res.profile)
      setBurst({ id, key: Date.now() })
      quests.refresh()
    } catch (e) {
      setError(e.message)
    } finally {
      setClaiming(null)
    }
  }

  const done = list?.filter((q) => q.claimed).length ?? 0
  return (
    <section>
      <SectionTitle aside={list && <span className="text-sm text-ink-400">{done}/{list.length} claimed · resets in {untilTomorrow()}</span>}>
        <span className="inline-flex items-center gap-2">
          <IconTargetArrow size={20} className="text-meme-yellow" /> Daily quests
        </span>
      </SectionTitle>
      {error && (
        <div className="mb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <div className="space-y-3">
        {!list
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-card" />)
          : list.map((q) => (
              <Card key={q.id} className={`relative overflow-hidden p-4 ${q.claimed ? 'opacity-70' : ''}`}>
                {burst?.id === q.id && <Confetti key={burst.key} Icon={IconBolt} count={24} />}
                <div className="flex items-center gap-4">
                  <span
                    className={`grid size-11 shrink-0 place-items-center rounded-xl ring-1 ${
                      q.claimed ? 'bg-up/15 text-up ring-up/30' : q.done ? 'bg-meme-yellow/15 text-meme-yellow ring-meme-yellow/40' : 'bg-ink-800 text-ink-400 ring-ink-700'
                    }`}
                  >
                    {q.claimed ? <IconCheck size={20} /> : <IconTargetArrow size={20} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{q.title}</span>
                      <span className="num shrink-0 text-xs font-semibold text-meme-yellow">+{q.xp} XP</span>
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-800">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${q.claimed ? 'bg-up' : 'bg-gradient-to-r from-meme-yellow to-meme-violet'}`}
                          style={{ width: `${(q.progress / q.target) * 100}%` }}
                        />
                      </div>
                      <span className="num w-10 shrink-0 text-right text-xs text-ink-400">
                        {q.progress}/{q.target}
                      </span>
                    </div>
                  </div>
                  {q.claimed ? (
                    <span className="w-20 shrink-0 text-center text-xs text-up">Claimed</span>
                  ) : (
                    <Button className="w-20 shrink-0 px-0 py-2" disabled={!q.done || claiming === q.id} onClick={() => claim(q.id)}>
                      Claim
                    </Button>
                  )}
                </div>
              </Card>
            ))}
      </div>
    </section>
  )
}

// ---------- leaderboard ----------

function GameLeaderboard({ board, me }) {
  const [by, setBy] = useState('xp')
  const [sent, setSent] = useState({})
  const [error, setError] = useState(null)
  const list = board.data
    ? [...board.data].sort((a, b) => (by === 'xp' ? b.xp - a.xp : (b.brainrotBest ?? -1) - (a.brainrotBest ?? -1)))
    : null

  const challenge = async (username) => {
    setError(null)
    try {
      await api.sendMessage(username, challengeMessage(me))
      setSent((s) => ({ ...s, [username]: true }))
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <section>
      <SectionTitle
        aside={
          <div className="flex rounded-full bg-ink-900 p-0.5 ring-1 ring-ink-700">
            {[
              ['xp', 'XP'],
              ['brainrot', 'Brainrot'],
            ].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setBy(id)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs transition ${by === id ? 'bg-ink-100 font-medium text-ink-950' : 'text-ink-400 hover:text-ink-100'}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        <span className="inline-flex items-center gap-2">
          <IconTrophy size={20} className="text-meme-yellow" /> Leaderboard
        </span>
      </SectionTitle>
      {error && (
        <div className="mb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <Card className="p-2">
        {!list ? (
          <div className="space-y-2 p-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        ) : (
          <ul className="space-y-1">
            {list.map((p, i) => (
              <li key={p.id} className={`flex items-center gap-3 rounded-2xl p-3 ${p.isMe ? 'bg-meme-violet/10 ring-1 ring-meme-violet/30' : 'hover:bg-ink-800/40'}`}>
                <span className={`num w-5 text-center text-sm font-semibold ${['text-amber-300', 'text-ink-300', 'text-orange-400'][i] ?? 'text-ink-400'}`}>{i + 1}</span>
                <UserAvatar username={p.username} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    @{p.username} {p.isMe && <span className="text-xs font-normal text-ink-400">(you)</span>}
                  </div>
                  <div className="text-xs text-ink-400">
                    Lv {p.level} · <span className="meme-text">{levelTitle(p.level)}</span>
                    {p.streak > 0 && (
                      <span className="ml-1 inline-flex items-center text-meme-yellow">
                        <IconFlame size={12} />
                        {p.streak}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  {by === 'xp' ? (
                    <div className="num text-sm font-semibold">{p.xp} XP</div>
                  ) : (
                    <div className="num text-sm font-semibold">{p.brainrotBest != null ? `${p.brainrotBest}%` : '—'}</div>
                  )}
                  <div className="text-[10px] text-ink-400">{by === 'xp' ? (p.brainrotBest != null ? `${p.brainrotBest}% brainrot` : 'no test yet') : (p.brainrotTitle ?? 'no test yet')}</div>
                </div>
                {!p.isMe &&
                  (sent[p.username] ? (
                    <span className="w-9 text-center text-xs text-up" title="Challenge sent">
                      <IconCheck size={16} className="mx-auto" />
                    </span>
                  ) : (
                    <button
                      onClick={() => challenge(p.username)}
                      title={`Challenge @${p.username}`}
                      aria-label={`Challenge ${p.username}`}
                      className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-meme-yellow ring-1 ring-meme-violet/40 transition hover:bg-meme-violet/20"
                    >
                      <IconSwords size={16} />
                    </button>
                  ))}
              </li>
            ))}
            {list.length < 2 && (
              <li className="px-4 py-6 text-center text-sm text-ink-400">
                <Quip className="block text-sm">A leaderboard of one. You're winning, technically.</Quip>
                <a href={href.friends} className="mt-2 inline-block font-medium text-accent hover:underline">
                  Add friends to compete
                </a>
              </li>
            )}
          </ul>
        )}
      </Card>
    </section>
  )
}

function Mini({ label, value }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-ink-400">{label}</div>
      <div className="num mt-0.5 text-ink-100">{value}</div>
    </div>
  )
}
