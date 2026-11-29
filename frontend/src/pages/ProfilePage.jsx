// Your account: personal information, password and appearance (dark / light). #/profile
import { IconCheck, IconExternalLink, IconLock, IconMoon, IconPalette, IconSun, IconUser } from '@tabler/icons-react'
import { useState } from 'react'
import { api } from '../lib/api.js'
import { href } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { useTheme } from '../lib/theme.js'
import { Button, Card, ErrorNote } from '../components/ui.jsx'
import { noAutofill } from '../lib/autofill.js'

const MAX_DISPLAY_NAME = 30
const MAX_BIO = 160
const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/

const inputClass =
  'mt-1.5 w-full rounded-xl bg-ink-800 px-4 py-3 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent'

export function ProfilePage() {
  const { user, openAuth } = useStore()

  if (user === undefined) return null
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <IconUser size={56} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Log in to see your profile</h1>
        <Button className="mt-6 px-6 py-2.5" onClick={() => openAuth('login')}>
          Log in
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center gap-4">
        <span className="grid size-16 shrink-0 place-items-center rounded-full bg-ink-800 text-2xl font-semibold uppercase ring-1 ring-ink-600">
          {user.username[0]}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{user.displayName || `@${user.username}`}</h1>
          <p className="text-sm text-ink-400">
            {user.displayName && <>@{user.username} · </>}
            Member since {new Date(user.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          </p>
        </div>
        <a
          href={href.user(user.username)}
          className="inline-flex items-center gap-1.5 rounded-full bg-ink-800 px-3 py-1.5 text-sm text-ink-300 ring-1 ring-ink-600 transition hover:text-ink-100 hover:ring-accent"
        >
          <IconExternalLink size={15} /> Public portfolio
        </a>
      </header>

      <PersonalInfo key={user.id} user={user} />
      <Appearance />
      <PasswordForm />
    </div>
  )
}

function Section({ icon: Icon, title, hint, children }) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Icon size={18} className="text-accent" /> {title}
      </h2>
      {hint && <p className="mt-1 text-sm text-ink-400">{hint}</p>}
      <div className="mt-5">{children}</div>
    </Card>
  )
}

function Saved({ children }) {
  return (
    <span className="inline-flex animate-pop-in items-center gap-1 text-sm text-up">
      <IconCheck size={16} /> {children}
    </span>
  )
}

function PersonalInfo({ user }) {
  const { updateUser } = useStore()
  const [username, setUsername] = useState(user.username)
  const [displayName, setDisplayName] = useState(user.displayName ?? '')
  const [bio, setBio] = useState(user.bio ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)

  const changes = {}
  if (username.trim() !== user.username) changes.username = username.trim()
  if (displayName.trim() !== (user.displayName ?? '')) changes.displayName = displayName
  if (bio.replace(/\s+/g, ' ').trim() !== (user.bio ?? '')) changes.bio = bio
  const dirty = Object.keys(changes).length > 0
  const usernameOk = USERNAME_RE.test(username.trim())

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const { user: next } = await api.updateProfile(changes)
      updateUser((u) => ({ ...u, ...next }))
      setUsername(next.username)
      setDisplayName(next.displayName ?? '')
      setBio(next.bio ?? '')
      setSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section icon={IconUser} title="Personal information" hint="Your display name and bio show on your public portfolio.">
      <form onSubmit={save} className="space-y-4">
        <label className="block">
          <span className="text-xs font-medium text-ink-300">Username</span>
          <div className="relative">
            <span className="pointer-events-none absolute left-4 top-1/2 mt-[3px] -translate-y-1/2 text-sm text-ink-400">@</span>
            <input
              {...noAutofill}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value)
                setSaved(false)
              }}
              autoCapitalize="none"
              spellCheck={false}
              maxLength={20}
              className={`${inputClass} pl-8`}
              aria-invalid={!usernameOk}
            />
          </div>
          <span className={`mt-1 block text-xs ${usernameOk ? 'text-ink-400' : 'text-down'}`}>
            3-20 letters, numbers or underscores. Your friends will see the new name.
          </span>
        </label>

        <label className="block">
          <span className="flex justify-between text-xs font-medium text-ink-300">
            Display name <span className="num font-normal text-ink-400">{displayName.length}/{MAX_DISPLAY_NAME}</span>
          </span>
          <input
            {...noAutofill}
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value.slice(0, MAX_DISPLAY_NAME))
              setSaved(false)
            }}
            placeholder="Optional, e.g. Diamond Hands Dave"
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className="flex justify-between text-xs font-medium text-ink-300">
            Bio <span className="num font-normal text-ink-400">{bio.length}/{MAX_BIO}</span>
          </span>
          <textarea
            {...noAutofill}
            value={bio}
            onChange={(e) => {
              setBio(e.target.value.slice(0, MAX_BIO))
              setSaved(false)
            }}
            rows={3}
            placeholder="Optional, e.g. Buys high, sells low, never learns"
            className={`${inputClass} resize-none`}
          />
        </label>

        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex items-center gap-3">
          <Button type="submit" className="px-5 py-2.5" disabled={busy || !dirty || !usernameOk}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
          {saved && !dirty && <Saved>Saved</Saved>}
        </div>
      </form>
    </Section>
  )
}

function Appearance() {
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  return (
    <Section icon={IconPalette} title="Appearance">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-ink-800 ring-1 ring-ink-600">
            {dark ? <IconMoon size={18} /> : <IconSun size={18} />}
          </span>
          <div>
            <div id="theme-label" className="text-sm font-medium">
              Dark mode
            </div>
            <div className="text-xs text-ink-400">{dark ? 'On: easy on the eyes at 3am' : 'Off: for touching grass in daylight'}</div>
          </div>
        </div>
        <button
          role="switch"
          aria-checked={dark}
          aria-labelledby="theme-label"
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          className={`relative h-7 w-12 shrink-0 cursor-pointer rounded-full ring-1 transition ${dark ? 'bg-accent ring-accent' : 'bg-ink-800 ring-ink-600'}`}
        >
          <span
            className={`absolute top-1 grid size-5 place-items-center rounded-full transition-all ${dark ? 'left-6 bg-ink-950 text-accent' : 'left-1 bg-ink-400 text-ink-950'}`}
          >
            {dark ? <IconMoon size={12} /> : <IconSun size={12} />}
          </span>
        </button>
      </div>
      <p className="mt-3 text-xs text-ink-400">Saved on this device.</p>
    </Section>
  )
}

function PasswordForm() {
  const { user } = useStore()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)

  const tooShort = next.length > 0 && next.length < 6
  const mismatch = confirm.length > 0 && next !== confirm
  const ready = current && next.length >= 6 && next === confirm

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await api.changePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      setSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section icon={IconLock} title="Password" hint="Changing it signs you out everywhere else.">
      <form onSubmit={submit} className="space-y-4">
        {/* Tells password managers which account this password belongs to. */}
        <input type="text" name="username" autoComplete="username" value={user?.username ?? ''} className="hidden" readOnly aria-hidden tabIndex={-1} />
        <label className="block">
          <span className="text-xs font-medium text-ink-300">Current password</span>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" className={inputClass} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-ink-300">New password</span>
            <input
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              placeholder="At least 6 characters"
              maxLength={72}
              className={inputClass}
            />
            {tooShort && <span className="mt-1 block text-xs text-down">At least 6 characters</span>}
          </label>
          <label className="block">
            <span className="text-xs font-medium text-ink-300">Confirm new password</span>
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              maxLength={72}
              className={inputClass}
            />
            {mismatch && <span className="mt-1 block text-xs text-down">Passwords don’t match</span>}
          </label>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="secondary" className="px-5 py-2.5" disabled={busy || !ready}>
            {busy ? 'Updating…' : 'Update password'}
          </Button>
          {saved && <Saved>Password updated</Saved>}
        </div>
      </form>
    </Section>
  )
}
