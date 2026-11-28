// Game pieces: XP ring, navbar level chip, level-up overlay and the Brainrot Test.
import { IconArrowLeft, IconBrain, IconFlame, IconRefresh, IconStarFilled, IconTrophy, IconX } from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { levelTitle } from '../lib/game.js'
import { href } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { Confetti } from './Confetti.jsx'
import { Button, ErrorNote } from './ui.jsx'

// Circular progress (0-1) with content in the middle.
export function Ring({ value, size = 56, stroke = 6, gradient = 'meme', children }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const id = useMemo(() => `ring-${Math.random().toString(36).slice(2)}`, [])
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <defs>
          <linearGradient id={id} x1="0" x2="1" y1="0" y2="1">
            {gradient === 'meme' ? (
              <>
                <stop offset="0" stopColor="var(--color-meme-yellow)" />
                <stop offset="1" stopColor="var(--color-meme-violet)" />
              </>
            ) : (
              <>
                <stop offset="0" stopColor="var(--color-accent)" />
                <stop offset="1" stopColor="var(--color-brand-deep)" />
              </>
            )}
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-ink-800)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.001, Math.min(1, value)) * c} ${c}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-center">{children}</span>
    </span>
  )
}

// Navbar: level with XP ring, plus the daily streak.
export function LevelChip() {
  const { game } = useStore()
  if (!game) return null
  return (
    <a
      href={href.play}
      title={`Level ${game.level} · ${levelTitle(game.level)} · ${game.levelXp}/${game.levelSize} XP to level ${game.level + 1}${game.streak ? ` · ${game.streak}-day streak` : ''}`}
      className="hidden items-center gap-1.5 rounded-full bg-ink-800/80 py-1 pl-1 pr-2.5 ring-1 ring-ink-600 transition hover:ring-meme-violet/60 md:inline-flex"
    >
      <Ring value={game.levelXp / game.levelSize} size={28} stroke={3}>
        <span className="num text-[11px] font-semibold text-ink-100">{game.level}</span>
      </Ring>
      <span className="text-xs font-medium text-ink-300">Lv</span>
      {game.streak > 0 && (
        <span className="num inline-flex items-center gap-0.5 text-xs font-semibold text-meme-yellow">
          <IconFlame size={14} />
          {game.streak}
        </span>
      )}
    </a>
  )
}

// Full-screen celebration when your level goes up (triggered from the store).
export function LevelUpOverlay() {
  const { levelUp, clearLevelUp } = useStore()
  useEffect(() => {
    if (!levelUp) return
    const t = setTimeout(clearLevelUp, 3200)
    return () => clearTimeout(t)
  }, [levelUp, clearLevelUp])
  if (!levelUp) return null
  return (
    <div
      role="status"
      aria-live="polite"
      onClick={clearLevelUp}
      className="fixed inset-0 z-[60] grid cursor-pointer animate-[moment_3.2s_ease-out_forwards] place-items-center bg-[radial-gradient(circle_at_50%_50%,rgb(177_140_255/0.35),rgb(10_23_27/0.92)_70%)]"
    >
      <div className="relative text-center">
        <Confetti count={48} Icon={IconStarFilled} />
        <Ring value={1} size={140} stroke={10}>
          <span className="num text-6xl font-semibold text-ink-100">{levelUp}</span>
        </Ring>
        <div className="meme-text mt-5 pb-1 text-5xl font-semibold tracking-tight sm:text-6xl">LEVEL UP</div>
        <div className="mt-2 text-lg text-ink-300">
          You're now a <span className="meme-text font-semibold">{levelTitle(levelUp)}</span>
        </div>
        <div className="mt-6 text-xs text-ink-400">tap to dismiss</div>
      </div>
    </div>
  )
}

// ---------- Brainrot Test ----------

export function QuizModal({ onClose, onDone }) {
  const { setGame } = useStore()
  const [questions, setQuestions] = useState(null)
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState({})
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = () => {
    setQuestions(null)
    setResult(null)
    setAnswers({})
    setStep(0)
    setError(null)
    api.quiz().then((d) => setQuestions(d.questions), (e) => setError(e.message))
  }
  useEffect(load, [])

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const choose = async (optionId) => {
    const q = questions[step]
    const next = { ...answers, [q.id]: optionId }
    setAnswers(next)
    if (step < questions.length - 1) {
      setStep(step + 1)
      return
    }
    setBusy(true)
    try {
      const res = await api.submitQuiz(next)
      setResult(res.result)
      setGame(res.profile)
      onDone?.(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const q = questions?.[step]
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-ink-950/85 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Brainrot Test" className="relative w-full max-w-lg animate-pop-in overflow-hidden rounded-3xl bg-ink-900 ring-1 ring-ink-700">
        <div className="flex items-center justify-between border-b border-ink-800 px-5 py-3">
          <span className="inline-flex items-center gap-2 font-semibold">
            <IconBrain size={18} className="text-meme-violet" /> Brainrot Test
          </span>
          <button onClick={onClose} aria-label="Close" className="grid size-8 cursor-pointer place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-ink-100">
            <IconX size={16} />
          </button>
        </div>

        {error && (
          <div className="p-5">
            <ErrorNote>{error}</ErrorNote>
          </div>
        )}

        {!result && !error && (
          <div className="p-5 sm:p-6">
            {/* progress */}
            <div className="mb-5 flex items-center gap-3">
              <button
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={step === 0 || busy}
                aria-label="Previous question"
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink-400 ring-1 ring-ink-700 hover:text-ink-100 disabled:invisible"
              >
                <IconArrowLeft size={15} />
              </button>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-meme-yellow to-meme-violet transition-all duration-300"
                  style={{ width: questions ? `${(step / questions.length) * 100}%` : '0%' }}
                />
              </div>
              <span className="num w-12 shrink-0 text-right text-xs text-ink-400">{questions ? `${step + 1}/${questions.length}` : ''}</span>
            </div>

            {!q ? (
              <div className="space-y-3">
                <div className="h-7 w-3/4 animate-pulse rounded-lg bg-ink-800" />
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-12 animate-pulse rounded-xl bg-ink-800" />
                ))}
              </div>
            ) : (
              <div key={q.id} className="animate-pop-in">
                <h3 className="text-xl font-semibold leading-snug tracking-tight">{q.text}</h3>
                <div className="mt-5 space-y-2">
                  {q.options.map((o, i) => (
                    <button
                      key={o.id}
                      disabled={busy}
                      onClick={() => choose(o.id)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-4 py-3 text-left text-sm ring-1 transition disabled:opacity-60 ${
                        answers[q.id] === o.id ? 'bg-meme-violet/15 ring-meme-violet/60' : 'bg-ink-800/60 ring-ink-700 hover:bg-ink-800 hover:ring-meme-violet/40'
                      }`}
                    >
                      <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-ink-900 text-xs text-ink-400 ring-1 ring-ink-700">
                        {String.fromCharCode(65 + i)}
                      </span>
                      {o.text}
                    </button>
                  ))}
                </div>
                <p className="mt-4 text-center text-xs text-ink-400">No wrong answers. Only honest ones.</p>
              </div>
            )}
          </div>
        )}

        {result && (
          <div className="relative p-6 text-center sm:p-8">
            <Confetti count={40} Icon={IconBrain} />
            <Ring value={result.score / 100} size={150} stroke={12}>
              <span>
                <span className="num block text-4xl font-semibold text-ink-100">{result.score}%</span>
                <span className="text-[10px] uppercase tracking-wider text-ink-400">brainrot</span>
              </span>
            </Ring>
            <div className="meme-text mt-5 pb-1 text-3xl font-semibold tracking-tight">{result.title}</div>
            <p className="mt-1 text-ink-300">{result.blurb}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2 text-sm">
              {result.xpEarned > 0 ? (
                <span className="meme-tag rounded-full px-3 py-1 font-medium">+{result.xpEarned} XP</span>
              ) : (
                <span className="rounded-full bg-ink-800 px-3 py-1 text-ink-400 ring-1 ring-ink-700">XP only for your first test each day</span>
              )}
              {result.newBest && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-3 py-1 font-medium text-amber-300 ring-1 ring-amber-400/30">
                  <IconTrophy size={14} /> New personal best
                </span>
              )}
              {!result.newBest && <span className="rounded-full bg-ink-800 px-3 py-1 text-ink-300 ring-1 ring-ink-700">Best: {result.best}%</span>}
            </div>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button variant="secondary" onClick={load}>
                <IconRefresh size={16} /> Retake
              </Button>
              <Button onClick={onClose}>Compare with friends</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
