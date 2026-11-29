import { IconLogin, IconRefresh, IconSparkles, IconX } from '@tabler/icons-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useStore } from '../lib/store.jsx'
import { Button, ErrorNote } from './ui.jsx'
import { noAutofill } from '../lib/autofill.js'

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
  const [captcha, setCaptcha] = useState(null)
  const [captchaAnswer, setCaptchaAnswer] = useState('')
  const [captchaFormat, setCaptchaFormat] = useState('image')
  const [captchaError, setCaptchaError] = useState(null)
  const [loadingCaptcha, setLoadingCaptcha] = useState(false)
  const inputRef = useRef(null)
  const captchaRequest = useRef(null)

  const loadCaptcha = useCallback(async (format) => {
    captchaRequest.current?.abort()
    const controller = new AbortController()
    captchaRequest.current = controller
    setCaptcha(null)
    setCaptchaAnswer('')
    setCaptchaFormat(format)
    setCaptchaError(null)
    setLoadingCaptcha(true)
    try {
      const challenge = await api.captcha(format, controller.signal)
      if (!controller.signal.aborted) setCaptcha(challenge)
    } catch (err) {
      if (!controller.signal.aborted) setCaptchaError(err.message)
    } finally {
      if (!controller.signal.aborted) setLoadingCaptcha(false)
    }
  }, [])

  useEffect(() => {
    if (authModal !== 'register') return
    loadCaptcha('image')
    return () => {
      captchaRequest.current?.abort()
      captchaRequest.current = null
    }
  }, [authModal, loadCaptcha])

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
    if (isRegister && (!captcha || !/^[a-z0-9]{6}$/i.test(captchaAnswer))) return setError('Enter the six-character code.')
    setBusy(true)
    setError(null)
    try {
      await login(authModal, username.trim(), password, captcha?.id, captchaAnswer)
      setPassword('')
    } catch (err) {
      setError(err.message)
      if (isRegister && captchaRequest.current) {
        if (err.status === 429) {
          setCaptcha(null)
          setCaptchaAnswer('')
        } else loadCaptcha(captchaFormat)
      }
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
        className="relative max-h-[calc(100dvh-2rem)] w-full max-w-sm animate-pop-in overflow-y-auto rounded-3xl bg-ink-900 p-6 ring-1 ring-ink-700 sm:p-8"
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
              You’ll start with <span className="font-medium text-aura">Â10,000</span>.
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
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              className="mt-1.5 w-full rounded-xl bg-ink-800 px-4 py-3 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
              placeholder="doge"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-ink-300">Password</span>
            <input
              type="password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              className="mt-1.5 w-full rounded-xl bg-ink-800 px-4 py-3 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
              placeholder="At least 6 characters"
            />
          </label>

          {isRegister && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-ink-300">Security code</legend>
              <div className="flex items-center gap-2">
                <div className="grid min-h-16 min-w-0 flex-1 place-items-center overflow-hidden rounded-xl bg-ink-800 ring-1 ring-ink-700" aria-busy={loadingCaptcha}>
                  {captcha?.image && <img src={`data:image/png;base64,${captcha.image}`} alt="Six-character verification code. An audio challenge is available." width={290} height={76} className="w-full" />}
                  {captcha?.audio && <audio controls src={`data:audio/wav;base64,${captcha.audio}`} aria-label="Spoken verification code" className="w-full" />}
                  {!captcha && <span className="text-xs text-ink-400" role="status">{loadingCaptcha ? 'Loading code…' : 'Code unavailable'}</span>}
                </div>
                <Button type="button" variant="secondary" className="size-10 shrink-0 !p-0" aria-label="Refresh code" disabled={busy || loadingCaptcha} onClick={() => loadCaptcha(captchaFormat)}>
                  <IconRefresh size={18} />
                </Button>
              </div>
              <button type="button" disabled={busy || loadingCaptcha} className="cursor-pointer text-xs text-accent hover:underline disabled:opacity-50"
                onClick={() => loadCaptcha(captchaFormat === 'image' ? 'audio' : 'image')}>
                {captchaFormat === 'image' ? 'Use audio code' : 'Use image code'}
              </button>
              {captchaFormat === 'audio' && <p id="captcha-audio-help" className="text-xs text-ink-400">Enter the first letter of each spoken word and each number as a digit.</p>}
              <input
                aria-label="Security code"
                aria-describedby={captchaFormat === 'audio' ? 'captcha-audio-help' : undefined}
                placeholder="Enter the code"
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value)}
                maxLength={6}
                {...noAutofill}
                spellCheck={false}
                disabled={busy || !captcha}
                className="w-full rounded-xl bg-ink-800 px-4 py-3 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent disabled:opacity-50"
              />
              {captchaError && <ErrorNote>{captchaError}</ErrorNote>}
            </fieldset>
          )}

          {error && <div role="alert"><ErrorNote>{error}</ErrorNote></div>}

          <Button type="submit" className="w-full py-3" disabled={busy || (isRegister && !captcha)}>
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
