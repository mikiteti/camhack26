// Friends, reactions and quick messages (backend: /api/friends, /friends/feed, /trades/:id/reactions,
// /messages, /social/inbox). Lives in the portfolio page's side column.
import {
  IconArrowBackUp,
  IconCheck,
  IconMessageCircle,
  IconSend,
  IconUserMinus,
  IconUserPlus,
  IconUsers,
  IconX,
} from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtAura, fmtShares, timeAgo } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { MAX_MESSAGE, QUICK_MESSAGES, REACTIONS, reactionById } from '../lib/social.js'
import { useStore } from '../lib/store.jsx'
import { Card, ErrorNote, MemeAvatar, Skeleton } from './ui.jsx'

// ---------- small pieces ----------

const AVATAR_HUES = [140, 170, 200, 30, 320, 260, 0, 45]
export function UserAvatar({ username, size = 'md' }) {
  const hash = [...username].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  const hue = AVATAR_HUES[hash % AVATAR_HUES.length]
  const cls = size === 'sm' ? 'size-7 text-[11px]' : 'size-9 text-sm'
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-semibold uppercase text-white ring-1 ring-white/10 ${cls}`}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 34% 46%), hsl(${hue + 20} 40% 22%))` }}
      aria-hidden
    >
      {username[0]}
    </span>
  )
}

function TradeLine({ side, shares, symbol }) {
  return (
    <>
      <span className={side === 'buy' ? 'text-up' : 'text-down'}>{side === 'buy' ? 'bought' : 'sold'}</span>{' '}
      <span className="num">{fmtShares(shares)}</span>{' '}
      <a href={href.stock(symbol)} className="font-medium text-ink-100 hover:underline">
        ${symbol}
      </a>
    </>
  )
}

// Quick-message chips plus a short free-text box.
function QuickMessage({ to, tradeId, onDone }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(null)

  const send = async (body) => {
    const msg = body.trim()
    if (!msg) return
    setBusy(true)
    setError(null)
    try {
      await api.sendMessage(to, msg, tradeId)
      setSent(msg)
      setText('')
      setTimeout(() => onDone?.(), 1200)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className="mt-3 flex animate-pop-in items-center gap-2 rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent ring-1 ring-accent/25">
        <IconCheck size={16} /> Sent “{sent}” to @{to}
      </div>
    )
  }

  return (
    <div className="mt-3 animate-pop-in space-y-2 rounded-xl bg-ink-950/50 p-3 ring-1 ring-ink-700">
      <div className="flex flex-wrap gap-1.5">
        {QUICK_MESSAGES.map((m) => (
          <button
            key={m}
            disabled={busy}
            onClick={() => send(m)}
            className="cursor-pointer rounded-full bg-ink-800 px-2.5 py-1 text-xs text-ink-100 ring-1 ring-ink-600 transition hover:bg-accent hover:text-ink-950 hover:ring-accent disabled:opacity-50"
          >
            {m}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
        className="flex items-center gap-2"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_MESSAGE))}
          placeholder={`Message @${to}`}
          aria-label={`Message ${to}`}
          className="min-w-0 flex-1 rounded-full bg-ink-800 px-3 py-1.5 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-ink-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Send message"
        >
          <IconSend size={15} />
        </button>
      </form>
      {error && <p className="text-xs text-down">{error}</p>}
    </div>
  )
}

// ---------- feed: friends' trades ----------

function FeedItem({ item: initial }) {
  const [item, setItem] = useState(initial)
  const [composing, setComposing] = useState(false)
  const [error, setError] = useState(null)

  // Keep counts fresh from polling, unless we just changed them ourselves.
  useEffect(() => setItem(initial), [initial])

  const toggle = async (reaction) => {
    setError(null)
    const removing = item.myReaction === reaction
    // optimistic update
    const counts = { ...item.reactions }
    if (item.myReaction) counts[item.myReaction] = Math.max(0, (counts[item.myReaction] ?? 1) - 1)
    if (!removing) counts[reaction] = (counts[reaction] ?? 0) + 1
    setItem({ ...item, reactions: counts, myReaction: removing ? null : reaction })
    try {
      const res = removing ? await api.unreact(item.id) : await api.react(item.id, reaction)
      setItem((cur) => ({ ...cur, ...res }))
    } catch (e) {
      setItem(initial)
      setError(e.message)
    }
  }

  return (
    <li className="rounded-2xl p-3 transition hover:bg-ink-800/40">
      <div className="flex gap-3">
        <UserAvatar username={item.user.username} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink-300">
            <span className="font-medium text-ink-100">@{item.user.username}</span>{' '}
            <TradeLine side={item.side} shares={item.shares} symbol={item.symbol} />
          </p>
          <p className="num mt-0.5 text-xs text-ink-400">
            {fmtAura(item.auraAmount)} aura · {timeAgo(item.createdAt)}
          </p>
        </div>
        <MemeAvatar symbol={item.symbol} size="sm" />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1 pl-12">
        {REACTIONS.map(({ id, label, Icon }) => {
          const count = item.reactions[id] ?? 0
          const mine = item.myReaction === id
          return (
            <button
              key={id}
              onClick={() => toggle(id)}
              title={label}
              aria-label={`${label}${count ? ` (${count})` : ''}`}
              aria-pressed={mine}
              className={`num inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-xs ring-1 transition ${
                mine
                  ? 'bg-accent text-ink-950 ring-accent'
                  : count
                    ? 'bg-ink-800 text-ink-100 ring-ink-600 hover:ring-accent/60'
                    : 'text-ink-400 ring-transparent hover:bg-ink-800 hover:text-ink-100'
              }`}
            >
              <Icon size={15} />
              {count > 0 && count}
            </button>
          )
        })}
        <button
          onClick={() => setComposing((v) => !v)}
          className={`ml-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs ring-1 transition ${
            composing ? 'bg-ink-700 text-ink-100 ring-ink-600' : 'text-ink-300 ring-ink-700 hover:text-ink-100'
          }`}
        >
          <IconMessageCircle size={15} /> Message
        </button>
      </div>
      {error && <p className="mt-1 pl-12 text-xs text-down">{error}</p>}
      {composing && (
        <div className="pl-12">
          <QuickMessage to={item.user.username} tradeId={item.id} onDone={() => setComposing(false)} />
        </div>
      )}
    </li>
  )
}

function FeedTab({ feed, hasFriends, goToFriends }) {
  if (!feed) return <ListSkeleton />
  if (!hasFriends) {
    return (
      <EmptyState icon={IconUsers} title="Trading is better with friends">
        Add friends to see what they buy and sell, react to their moves and send quick messages.
        <button onClick={goToFriends} className="mt-3 block w-full cursor-pointer text-sm font-medium text-accent hover:underline">
          Add a friend
        </button>
      </EmptyState>
    )
  }
  if (!feed.length) {
    return <EmptyState icon={IconUsers} title="Quiet in here">Your friends haven't traded yet. Nudge them.</EmptyState>
  }
  return (
    <ul className="space-y-1">
      {feed.map((item) => (
        <FeedItem key={item.id} item={item} />
      ))}
    </ul>
  )
}

// ---------- inbox: reactions + messages you received ----------

function InboxItem({ item }) {
  const [replying, setReplying] = useState(false)
  const r = item.type === 'reaction' ? reactionById[item.reaction] : null
  return (
    <li className={`rounded-2xl p-3 transition hover:bg-ink-800/40 ${item.read ? '' : 'bg-accent-soft/40'}`}>
      <div className="flex gap-3">
        <div className="relative">
          <UserAvatar username={item.from.username} />
          {r && (
            <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full bg-accent text-ink-950 ring-2 ring-ink-900">
              <r.Icon size={12} />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1 text-sm">
          {item.type === 'reaction' ? (
            <p className="text-ink-300">
              <span className="font-medium text-ink-100">@{item.from.username}</span> reacted{' '}
              <span className="font-medium text-accent">{r?.label ?? item.reaction}</span> to your{' '}
              {item.trade.side} of <span className="num">{fmtShares(item.trade.shares)}</span>{' '}
              <a href={href.stock(item.trade.symbol)} className="font-medium text-ink-100 hover:underline">
                ${item.trade.symbol}
              </a>
            </p>
          ) : (
            <>
              <p className="text-ink-300">
                <span className="font-medium text-ink-100">@{item.from.username}</span>
                {item.trade && (
                  <>
                    {' '}
                    on your {item.trade.side} of ${item.trade.symbol}
                  </>
                )}
              </p>
              <p className="mt-1 inline-block rounded-2xl rounded-tl-sm bg-ink-800 px-3 py-1.5 text-ink-100 ring-1 ring-ink-700">
                {item.body}
              </p>
            </>
          )}
          <div className="mt-1 flex items-center gap-3 text-xs text-ink-400">
            <span>{timeAgo(item.createdAt)}</span>
            <button onClick={() => setReplying((v) => !v)} className="inline-flex cursor-pointer items-center gap-1 hover:text-ink-100">
              <IconArrowBackUp size={13} /> Reply
            </button>
          </div>
          {replying && <QuickMessage to={item.from.username} onDone={() => setReplying(false)} />}
        </div>
      </div>
    </li>
  )
}

function InboxTab({ inbox }) {
  if (!inbox) return <ListSkeleton />
  if (!inbox.items.length) {
    return (
      <EmptyState icon={IconMessageCircle} title="Nothing yet">
        When friends react to your trades or message you, it shows up here.
      </EmptyState>
    )
  }
  return (
    <ul className="space-y-1">
      {inbox.items.map((item) => (
        <InboxItem key={item.id} item={item} />
      ))}
    </ul>
  )
}

// ---------- friends: add, requests, list ----------

function FriendsTab({ data, refresh }) {
  const [username, setUsername] = useState('')
  const [note, setNote] = useState(null) // { ok, text }
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(null)
  const [messaging, setMessaging] = useState(null)

  const act = async (fn) => {
    setBusy(true)
    try {
      await fn()
      await refresh()
    } catch (e) {
      setNote({ ok: false, text: e.message })
    } finally {
      setBusy(false)
    }
  }

  const add = (e) => {
    e.preventDefault()
    const name = username.trim().replace(/^@/, '')
    if (!name) return
    setNote(null)
    act(async () => {
      const res = await api.addFriend(name)
      setUsername('')
      setNote({
        ok: true,
        text: res.status === 'accepted' ? `You and @${res.friend.username} are now friends` : `Request sent to @${res.friend.username}`,
      })
    })
  }

  return (
    <div className="space-y-5">
      <form onSubmit={add} className="space-y-2">
        <label htmlFor="add-friend" className="text-xs font-medium text-ink-300">
          Add a friend by username
        </label>
        <div className="flex gap-2">
          <input
            id="add-friend"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@username"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-full bg-ink-800 px-4 py-2 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
          />
          <button
            type="submit"
            disabled={busy || !username.trim()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-ink-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <IconUserPlus size={16} /> Add
          </button>
        </div>
        {note && <p className={`text-xs ${note.ok ? 'text-accent' : 'text-down'}`}>{note.text}</p>}
      </form>

      {!data ? (
        <ListSkeleton />
      ) : (
        <>
          {data.incoming.length > 0 && (
            <Section title="Requests for you" count={data.incoming.length}>
              {data.incoming.map((r) => (
                <PersonRow key={r.requestId} username={r.username} sub={`asked ${timeAgo(r.createdAt)}`}>
                  <IconButton label={`Accept ${r.username}`} tone="accent" disabled={busy} onClick={() => act(() => api.acceptFriend(r.requestId))}>
                    <IconCheck size={16} />
                  </IconButton>
                  <IconButton label={`Decline ${r.username}`} disabled={busy} onClick={() => act(() => api.declineFriend(r.requestId))}>
                    <IconX size={16} />
                  </IconButton>
                </PersonRow>
              ))}
            </Section>
          )}

          <Section title="Friends" count={data.friends.length}>
            {data.friends.length === 0 && <p className="px-2 py-3 text-sm text-ink-400">No friends yet. Add someone above.</p>}
            {data.friends.map((f) => (
              <div key={f.id}>
                <PersonRow username={f.username} sub={`friends since ${new Date(f.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}>
                  <IconButton label={`Message ${f.username}`} onClick={() => setMessaging(messaging === f.username ? null : f.username)}>
                    <IconMessageCircle size={16} />
                  </IconButton>
                  {confirmRemove === f.id ? (
                    <button
                      disabled={busy}
                      onClick={() => act(() => api.removeFriend(f.id)).then(() => setConfirmRemove(null))}
                      className="cursor-pointer rounded-full bg-sell px-2.5 py-1 text-xs font-medium text-white"
                    >
                      Remove?
                    </button>
                  ) : (
                    <IconButton label={`Remove ${f.username}`} onClick={() => setConfirmRemove(f.id)}>
                      <IconUserMinus size={16} />
                    </IconButton>
                  )}
                </PersonRow>
                {messaging === f.username && (
                  <div className="px-2 pb-2">
                    <QuickMessage to={f.username} onDone={() => setMessaging(null)} />
                  </div>
                )}
              </div>
            ))}
          </Section>

          {data.outgoing.length > 0 && (
            <Section title="Waiting for them" count={data.outgoing.length}>
              {data.outgoing.map((r) => (
                <PersonRow key={r.requestId} username={r.username} sub="request sent">
                  <button
                    disabled={busy}
                    onClick={() => act(() => api.declineFriend(r.requestId))}
                    className="cursor-pointer rounded-full px-2.5 py-1 text-xs text-ink-400 ring-1 ring-ink-700 hover:text-ink-100"
                  >
                    Cancel
                  </button>
                </PersonRow>
              ))}
            </Section>
          )}
        </>
      )}
    </div>
  )
}

function Section({ title, count, children }) {
  return (
    <div>
      <h4 className="mb-1 flex items-center gap-2 px-2 font-mono text-[10px] uppercase tracking-wider text-ink-400">
        {title} <span className="num rounded-full bg-ink-800 px-1.5 text-ink-300">{count}</span>
      </h4>
      <div className="space-y-0.5">{children}</div>
    </div>
  )
}

function PersonRow({ username, sub, children }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink-800/40">
      <UserAvatar username={username} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">@{username}</div>
        <div className="text-xs text-ink-400">{sub}</div>
      </div>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  )
}

function IconButton({ label, tone, children, ...props }) {
  return (
    <button
      title={label}
      aria-label={label}
      className={`grid size-8 cursor-pointer place-items-center rounded-full ring-1 transition disabled:opacity-40 ${
        tone === 'accent' ? 'bg-accent text-ink-950 ring-accent hover:brightness-110' : 'text-ink-300 ring-ink-700 hover:bg-ink-800 hover:text-ink-100'
      }`}
      {...props}
    >
      {children}
    </button>
  )
}

function EmptyState({ icon: Icon, title, children }) {
  return (
    <div className="px-4 py-10 text-center">
      <Icon size={36} stroke={1.5} className="mx-auto text-ink-400" />
      <p className="mt-3 font-medium">{title}</p>
      <div className="mt-1 text-sm text-ink-400">{children}</div>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-2 p-1">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </div>
  )
}

// ---------- the panel ----------

export function SocialPanel() {
  const { unread, setUnread } = useStore()
  const [tab, setTab] = useState('feed')
  const friends = usePoll(() => api.friends(), 10000)
  const feed = usePoll(() => api.friendFeed(30).then((d) => d.feed), 8000)
  const inbox = usePoll(() => api.inbox(30), 8000)

  // Opening the inbox marks it read (after a moment, so new items still show highlighted).
  useEffect(() => {
    if (tab !== 'inbox' || !inbox.data?.unread) return
    const t = setTimeout(() => {
      api.markInboxRead().then(() => setUnread(0), () => {})
    }, 2500)
    return () => clearTimeout(t)
  }, [tab, inbox.data?.unread, setUnread])

  const incoming = friends.data?.incoming.length ?? 0
  const tabs = [
    { id: 'feed', label: 'Friends feed' },
    { id: 'inbox', label: 'Inbox', badge: unread },
    { id: 'friends', label: 'Friends', badge: incoming },
  ]

  return (
    <Card className="overflow-hidden">
      <div className="flex border-b border-ink-700 p-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`relative flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-sm transition ${
              tab === t.id ? 'bg-ink-800 font-medium text-ink-100' : 'text-ink-400 hover:text-ink-100'
            }`}
          >
            {t.label}
            {t.badge > 0 && (
              <span className="num grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-white">
                {t.badge > 9 ? '9+' : t.badge}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="max-h-[640px] overflow-y-auto p-2">
        {(friends.error || feed.error || inbox.error) && (
          <div className="p-2">
            <ErrorNote>{(friends.error || feed.error || inbox.error).message}</ErrorNote>
          </div>
        )}
        {tab === 'feed' && (
          <FeedTab feed={feed.data} hasFriends={(friends.data?.friends.length ?? 0) > 0 || !friends.data} goToFriends={() => setTab('friends')} />
        )}
        {tab === 'inbox' && <InboxTab inbox={inbox.data} />}
        {tab === 'friends' && <FriendsTab data={friends.data} refresh={async () => { await friends.refresh(); feed.refresh() }} />}
      </div>
    </Card>
  )
}
