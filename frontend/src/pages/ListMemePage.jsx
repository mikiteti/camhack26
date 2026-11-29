// List a new meme: name, ticker, description and icon. Costs the listing fee, which becomes the
// creator's first shares. The backend checks for duplicates and runs the content check.
import { IconArrowLeft, IconLock, IconPhotoUp, IconRocket, IconShieldCheck } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtPrice } from '../lib/format.js'
import { href } from '../lib/hooks.js'
import { useStore } from '../lib/store.jsx'
import { Button, Card, ErrorNote } from '../components/ui.jsx'
import { noAutofill } from '../lib/autofill.js'

const MAX_SIDE = 768 // the server makes a 256 px icon; this just keeps uploads small

// Reads the picked file and scales it down in the browser, so a 12 MP photo isn't sent whole.
async function toDataUrl(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error("That file couldn't be read as an image"))
      el.src = url
    })
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.9)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function ListMemePage() {
  const { user, aura, openAuth, afterTrade } = useStore()
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState(null)
  const [info, setInfo] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  // Limits, cost, and live clash checks for the name and ticker as you type.
  useEffect(() => {
    const id = setTimeout(() => {
      api.listingInfo(name.trim(), symbol.trim()).then(setInfo, () => {})
    }, 300)
    return () => clearTimeout(id)
  }, [name, symbol, user])

  const pickFile = async (file) => {
    if (!file) return
    setError(null)
    try {
      setIcon(await toDataUrl(file))
    } catch (e) {
      setError({ message: e.message })
    }
  }

  const cost = info?.cost ?? 1000
  const slotsLeft = info ? info.perDay - info.usedToday : 1
  const problems = info?.problems ?? {}
  const fieldError = (f) => (error?.field === f ? error.message : null) ?? problems[f] ?? null
  const canSubmit =
    user && !busy && icon && name.trim().length >= 3 && /^[A-Z0-9]{2,5}$/.test(symbol) && !problems.name && !problems.symbol &&
    slotsLeft > 0 && (aura ?? 0) >= cost && info?.moderationEnabled !== false

  const submit = async (e) => {
    e.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.listMeme({ name: name.trim(), symbol, description: description.trim(), icon })
      afterTrade(res)
      window.location.hash = href.stock(res.stock.symbol)
    } catch (err) {
      setError({ message: err.message, field: err.data?.field })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <a href={href.market} className="inline-flex items-center gap-1 text-sm text-ink-400 hover:text-ink-100">
        <IconArrowLeft size={15} /> Market
      </a>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight">List a meme</h1>
      <p className="mt-2 text-ink-300">
        Listing costs <span className="text-aura">{fmtAura(cost)}</span>. That aura opens the pool and buys you the first
        shares, so if your meme takes off, you're the earliest holder.
      </p>

      <div className="mt-6 grid gap-6 md:grid-cols-[1fr_260px]">
        <Card className="p-5 sm:p-6">
          <form onSubmit={submit} className="space-y-5">
            <div>
              <span className="text-sm font-medium">Icon</span>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={`mt-2 grid size-32 cursor-pointer place-items-center overflow-hidden rounded-3xl ring-1 transition hover:ring-accent ${
                  error?.field === 'icon' ? 'ring-down' : 'ring-ink-600'
                } bg-ink-800`}
              >
                {icon ? (
                  <img src={icon} alt="Your meme's icon" className="size-full object-cover" />
                ) : (
                  <span className="flex flex-col items-center gap-1 text-xs text-ink-400">
                    <IconPhotoUp size={28} /> Upload a picture
                  </span>
                )}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => pickFile(e.target.files?.[0])}
              />
              <p className="mt-1 text-xs text-ink-400">PNG, JPEG, WebP or GIF. It's cropped to a square.</p>
              {fieldError('icon') && <p className="mt-1 text-xs text-down">{fieldError('icon')}</p>}
            </div>

            <Field label="Name" error={name.trim().length >= 3 ? fieldError('name') : null}>
              <input
                {...noAutofill}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                placeholder="Sleepy Penguin"
                className="w-full rounded-xl bg-ink-800 px-3 py-2.5 ring-1 ring-ink-600 outline-none focus:ring-accent"
              />
            </Field>

            <Field label="Ticker" hint="2 to 5 letters or numbers" error={symbol.length >= 2 ? fieldError('symbol') : null}>
              <input
                {...noAutofill}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))}
                placeholder="ZZPG"
                className="num w-40 rounded-xl bg-ink-800 px-3 py-2.5 font-semibold uppercase ring-1 ring-ink-600 outline-none focus:ring-accent"
              />
            </Field>

            <Field label="Description" hint={`${description.length}/200`}>
              <textarea
                {...noAutofill}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={200}
                rows={3}
                placeholder="What's the meme, and why will it moon?"
                className="w-full resize-none rounded-xl bg-ink-800 px-3 py-2.5 ring-1 ring-ink-600 outline-none focus:ring-accent"
              />
            </Field>

            {error && !error.field && <ErrorNote>{error.message}</ErrorNote>}
            {info?.moderationEnabled === false && (
              <ErrorNote>Listing is paused until the content check is set up on the server.</ErrorNote>
            )}
            {user && slotsLeft <= 0 && <ErrorNote>You've used today's {info.perDay} listings. Come back tomorrow.</ErrorNote>}
            {user && aura != null && aura < cost && <ErrorNote>You need {fmtAura(cost)} to list a meme.</ErrorNote>}

            {user ? (
              <Button type="submit" className="w-full py-3" disabled={!canSubmit}>
                <IconRocket size={18} /> {busy ? 'Checking your meme…' : `List it for ${fmtAura(cost)}`}
              </Button>
            ) : (
              <Button type="button" className="w-full py-3" onClick={() => openAuth('register')}>
                Sign up to list a meme
              </Button>
            )}
          </form>
        </Card>

        <div className="space-y-3 text-sm text-ink-300">
          <Rule Icon={IconRocket} title="Opening price">
            Pools open at {fmtPrice(info?.startPrice ?? 10)} a share. Your {fmtAura(cost)} buy lifts it about 10%.
          </Rule>
          <Rule Icon={IconLock} title={`${info?.lockHours ?? 24}h lock`}>
            You can't sell your own meme for the first {info?.lockHours ?? 24} hours. No instant pump and dump.
          </Rule>
          <Rule Icon={IconShieldCheck} title="Checked before it goes live">
            Copies of existing names, tickers or pictures are refused, and every meme passes an automatic content check.
            {info && ` You can list ${info.perDay} a day.`}
          </Rule>
          <p className="px-1 text-xs text-ink-400">
            Players can report memes. If enough of them do, the meme is removed and every holder is paid back in aura at
            the pool's price.
          </p>
        </div>
      </div>
    </div>
  )
}

function Field({ label, hint, error, children }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm font-medium">
        {label}
        {hint && <span className="text-xs font-normal text-ink-400">{hint}</span>}
      </span>
      <div className="mt-2">{children}</div>
      {error && <p className="mt-1 text-xs text-down">{error}</p>}
    </label>
  )
}

function Rule({ Icon, title, children }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 font-medium text-ink-100">
        <Icon size={16} className="text-accent" /> {title}
      </div>
      <p className="mt-1">{children}</p>
    </Card>
  )
}
