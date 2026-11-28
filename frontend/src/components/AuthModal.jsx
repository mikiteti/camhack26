import { IconLogin, IconSparkles, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { Button, ErrorNote } from './ui.jsx'

// Same rules as backend/src/routes/auth.js, checked up front for quick feedback.
function validate(username, password) {
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return 'Username must be 3–20 letters, numbers or underscores.'
  if (password.length < 6 || password.length > 72) return 'Password must be 6–72 characters.'
  return null
}

export function AuthModal() {
  const { authModal, closeAuth, openAuth, login } = useStore()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)

  // Focus the username field only when the window opens or switches mode,
  // never on background re-renders (prices poll every 5 s).
  useEffect(() => {
    if (!authModal) return
    setError(null)
    inputRef.current?.focus()
  }, [authModal])

  useEffect(() => {
    if (!authModal) return
    const onKey = (e) => e.key === 'Escape' && closeAuth()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [authModal, closeAuth])

  if (!authModal) return null
  const isRegister = authModal === 'register'

  const submit = async (e) => {
    e.preventDefault()
    const problem = validate(username.trim(), password)
    if (problem) return setError(problem)
    setBusy(true)
    setError(null)
    try {
      await login(authModal, username.trim(), password)
      setPassword('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-ink-950/80 backdrop-blur-sm" onClick={closeAuth} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        className="relative w-full max-w-sm animate-pop-in rounded-3xl bg-ink-900 p-6 ring-1 ring-ink-700 sm:p-8"
      >
        <button
          onClick={closeAuth}
          className="absolute right-4 top-4 grid size-8 cursor-pointer place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-ink-100"
          aria-label="Close"
        >
          <IconX size={16} />
        </button>

        <div className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent ring-1 ring-accent/30">
          {isRegister ? <IconSparkles size={24} /> : <IconLogin size={24} />}
        </div>
        <h2 id="auth-title" className="mt-3 text-2xl font-semibold tracking-tight">
          {isRegister ? 'Create your account' : 'Log in'}
        </h2>
        <p className="mt-1.5 text-sm text-ink-300">
          {isRegister ? (
            <>
              You’ll start with <span className="font-medium text-aura">1,000,000 aura</span>.
            </>
          ) : (
            'Log in to trade and see your portfolio.'
          )}
        </p>

        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="block">
            <span className="text-xs font-medium text-ink-300">Username</span>
            <input
              ref={inputRef}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              className="mt-1.5 w-full rounded-xl bg-ink-800 px-4 py-3 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
              placeholder="doge"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-ink-300">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              className="mt-1.5 w-full rounded-xl bg-ink-800 px-4 py-3 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
              placeholder="At least 6 characters"
            />
          </label>

          {error && <ErrorNote>{error}</ErrorNote>}

          <Button type="submit" className="w-full py-3" disabled={busy}>
            {busy ? (isRegister ? 'Creating account…' : 'Logging in…') : isRegister ? 'Create account' : 'Log in'}
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-ink-400">
          {isRegister ? 'Already have an account?' : 'Need an account?'}{' '}
          <button
            onClick={() => openAuth(isRegister ? 'login' : 'register')}
            className="cursor-pointer font-medium text-ink-100 underline-offset-4 hover:underline"
          >
            {isRegister ? 'Log in' : 'Create an account'}
          </button>
        </p>
      </div>
    </div>
  )
}
