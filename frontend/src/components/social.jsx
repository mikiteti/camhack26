// Friends, reactions and quick messages (backend: /api/friends, /friends/feed, /trades/:id/reactions,
// /messages, /social/inbox). Lives in the portfolio page's side column.
import {
  IconArrowBackUp,
  IconChevronDown,
  IconCrown,
  IconCheck,
  IconMessageCircle,
  IconSend,
  IconTrophy,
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
import { boardTitles, rankFor, roastsAndToasts } from '../lib/fun.js'
import { AchievementGrid } from './Achievements.jsx'
import { useStore } from '../lib/store.jsx'
import { Card, Change, ErrorNote, MemeAvatar, MemeTag, RankBadge, Skeleton } from './ui.jsx'
import { fmtCompact } from '../lib/format.js'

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
        Â{symbol}
      </a>
    </>
  )
}

// Quick-message chips plus a short free-text box.
function QuickMessage({ to, tradeId, trade, onDone }) {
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
      {trade && <RoastToast trade={trade} busy={busy} onPick={send} />}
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


// Generated one-tap replies about a specific trade: two toasts (nice) and two roasts (not nice).
function RoastToast({ trade, busy, onPick }) {
  const { toasts, roasts } = roastsAndToasts(trade)
  const row = (label, list, cls) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`w-12 shrink-0 font-mono text-[10px] uppercase tracking-wider ${cls}`}>{label}</span>
      {list.map((m) => (
        <button
          key={m}
          disabled={busy}
          onClick={() => onPick(m)}
          className="cursor-pointer rounded-full bg-meme-violet/10 px-2.5 py-1 text-left text-xs ring-1 ring-meme-violet/35 transition hover:bg-meme-violet/25 disabled:opacity-50"
        >
          <span className="meme-text">{m}</span>
        </button>
      ))}
    </div>
  )
  return (
    <div className="space-y-1.5 border-b border-ink-800 pb-2">
      {row('Toast', toasts, 'text-meme-yellow')}
      {row('Roast', roasts, 'text-meme-violet')}
    </div>
  )
}

// ---------- feed: friends' trades ----------

function FeedItem({ item: initial, rank }) {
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
          {rank && (
            <div className="mt-1">
              <RankBadge rank={rank} size="xs" />
            </div>
          )}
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
          <QuickMessage to={item.user.username} tradeId={item.id} trade={item} onDone={() => setComposing(false)} />
        </div>
      )}
    </li>
  )
}

function FeedTab({ feed, hasFriends, goToFriends, ranks }) {
  if (!feed) return <ListSkeleton />
  if (!hasFriends) {
    return (
      <EmptyState icon={IconUsers} title="See what your friends trade">
        Add a friend by username to see their trades here.
        <button onClick={goToFriends} className="mt-3 block w-full cursor-pointer text-sm font-medium text-accent hover:underline">
          Add a friend
        </button>
      </EmptyState>
    )
  }
  if (!feed.length) {
    return <EmptyState icon={IconUsers} title="No trades from friends">You’ll see their next buy or sell here.</EmptyState>
  }
  return (
    <ul className="space-y-1">
      {feed.map((item) => (
        <FeedItem key={item.id} item={item} rank={ranks[item.user.username]} />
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
                Â{item.trade.symbol}
              </a>
            </p>
          ) : (
            <>
              <p className="text-ink-300">
                <span className="font-medium text-ink-100">@{item.from.username}</span>
                {item.trade && (
                  <>
                    {' '}
                    on your {item.trade.side} of Â{item.trade.symbol}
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
      <EmptyState icon={IconMessageCircle} title="Your inbox is empty">
        Messages and reactions to your trades appear here.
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
            <Section title="Incoming requests" count={data.incoming.length}>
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
            {data.friends.length === 0 && <p className="px-2 py-3 text-sm text-ink-400">Enter a username above to send a friend request.</p>}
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
            <Section title="Sent requests" count={data.outgoing.length}>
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


// ---------- board: you + friends ranked ----------

function BoardRow({ p, position, titles }) {
  const [open, setOpen] = useState(false)
  const [badges, setBadges] = useState(null)
  const toggle = () => {
    setOpen((v) => !v)
    if (!badges) api.achievements(p.isMe ? undefined : p.username).then((d) => setBadges(d.achievements), () => setBadges([]))
  }
  const medal = ['text-amber-300', 'text-ink-300', 'text-orange-400'][position]
  return (
    <li className={`rounded-2xl transition ${p.isMe ? 'bg-accent-soft/50 ring-1 ring-accent/25' : 'hover:bg-ink-800/40'}`}>
      <button onClick={toggle} className="flex w-full cursor-pointer items-center gap-3 p-3 text-left" aria-expanded={open}>
        <span className={`num w-5 text-center text-sm font-semibold ${medal ?? 'text-ink-400'}`}>{position + 1}</span>
        <UserAvatar username={p.username} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-sm font-medium">
            @{p.username}
            {p.isMe && <span className="text-xs font-normal text-ink-400">(you)</span>}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            <RankBadge rank={rankFor(p)} size="xs" />
            {(titles[p.username] ?? []).map((t) => (
              <MemeTag key={t} size="xs" icon={t === 'Biggest Loser' ? IconCrown : undefined}>
                {t}
              </MemeTag>
            ))}
          </div>
        </div>
        <div className="text-right">
          <div className="num text-sm">{fmtCompact(p.netWorth)}</div>
          <Change pct={p.pnlPercent} className="text-xs" />
        </div>
        <IconChevronDown size={16} className={`shrink-0 text-ink-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3 pb-3">
          <div className="mb-2 flex justify-between text-xs text-ink-400">
            <span>
              {p.buys} buys · {p.sells} sells
            </span>
            <span>Badges</span>
          </div>
          <AchievementGrid items={badges} compact />
        </div>
      )}
    </li>
  )
}

function BoardTab({ board, goToFriends }) {
  if (!board) return <ListSkeleton />
  const titles = boardTitles(board)
  return (
    <div>
      <ul className="space-y-1">
        {board.map((p, i) => (
          <BoardRow key={p.id} p={p} position={i} titles={titles} />
        ))}
      </ul>
      {board.length < 2 && (
        <EmptyState icon={IconUsers} title="A leaderboard of one">
          <span className="meme-text italic">You're winning, technically.</span> Add friends to make it a competition.
          <button onClick={goToFriends} className="mt-3 block w-full cursor-pointer text-sm font-medium text-accent hover:underline">
            Add a friend
          </button>
        </EmptyState>
      )}
    </div>
  )
}

// ---------- the Friends page ----------
// Feed + inbox in the main column; leaderboard and friend management alongside.

function SectionCard({ title, icon: Icon, badge, aside, id, children }) {
  return (
    <Card id={id} className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-ink-700 px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold">
          {Icon && <Icon size={18} className="text-accent" />}
          {title}
          {badge > 0 && (
            <span className="num grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-white">
              {badge > 9 ? '9+' : badge}
            </span>
          )}
        </h2>
        {aside}
      </div>
      <div className="p-2">{children}</div>
    </Card>
  )
}

export function SocialPage() {
  const { user, openAuth, unread, setUnread, board, refreshBoard } = useStore()
  const [tab, setTab] = useState('feed')
  const friends = usePoll(() => (user ? api.friends() : Promise.resolve(null)), 10000, [user?.id])
  const feed = usePoll(() => (user ? api.friendFeed(50).then((d) => d.feed) : Promise.resolve(null)), 8000, [user?.id])
  const inbox = usePoll(() => (user ? api.inbox(50) : Promise.resolve(null)), 8000, [user?.id])

  // Opening the inbox marks it read (after a moment, so new items still show highlighted).
  useEffect(() => {
    if (tab !== 'inbox' || !inbox.data?.unread) return
    const t = setTimeout(() => {
      api.markInboxRead().then(() => setUnread(0), () => {})
    }, 2500)
    return () => clearTimeout(t)
  }, [tab, inbox.data?.unread, setUnread])

  if (user === undefined) return null
  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <IconUsers size={64} stroke={1.5} className="mx-auto text-ink-400" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Trading is better with friends</h1>
        <p className="mt-2 text-ink-300">Log in to add friends, react to their trades and see who's winning.</p>
        <div className="mt-6 flex justify-center gap-3">
          <button onClick={() => openAuth('register')} className="cursor-pointer rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-ink-950 hover:brightness-110">
            Sign up
          </button>
          <button onClick={() => openAuth('login')} className="cursor-pointer rounded-full bg-ink-800 px-5 py-2.5 text-sm font-semibold ring-1 ring-ink-600 hover:bg-ink-700">
            Log in
          </button>
        </div>
      </div>
    )
  }

  const incoming = friends.data?.incoming.length ?? 0
  const friendCount = friends.data?.friends.length ?? 0
  const ranks = Object.fromEntries((board ?? []).map((p) => [p.username, rankFor(p)]))
  const error = friends.error || feed.error || inbox.error
  const goToFriends = () => {
    document.getElementById('manage-friends')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setTimeout(() => document.getElementById('add-friend')?.focus(), 400)
  }
  const tabs = [
    { id: 'feed', label: 'Friends’ trades', Icon: IconUsers },
    { id: 'inbox', label: 'Inbox', Icon: IconMessageCircle, badge: unread },
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Friends</h1>
        <p className="mt-0.5 text-sm text-ink-400">
          {friends.data ? `${friendCount} ${friendCount === 1 ? 'friend' : 'friends'}` : 'Loading…'}
          {incoming > 0 && <span className="text-signal"> · {incoming} waiting for you</span>}
          <span className="meme-text italic"> · watch them win, roast them when they don't</span>
        </p>
      </div>

      {error && <ErrorNote>{error.message}</ErrorNote>}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* main: feed + inbox */}
        <Card className="min-w-0 self-start overflow-hidden">
          <div className="flex gap-1 border-b border-ink-700 p-1.5">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl py-2.5 text-sm transition ${
                  tab === t.id ? 'bg-ink-800 font-medium text-ink-100' : 'text-ink-400 hover:text-ink-100'
                }`}
              >
                <t.Icon size={16} />
                {t.label}
                {t.badge > 0 && (
                  <span className="num grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-white">
                    {t.badge > 9 ? '9+' : t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="p-2 sm:p-3">
            {tab === 'feed' ? (
              <FeedTab feed={feed.data} ranks={ranks} hasFriends={friendCount > 0 || !friends.data} goToFriends={goToFriends} />
            ) : (
              <InboxTab inbox={inbox.data} />
            )}
          </div>
        </Card>

        {/* side: leaderboard + manage friends */}
        <div className="space-y-6">
          <SectionCard title="Leaderboard" icon={IconTrophy} aside={<span className="text-xs text-ink-400">by net worth</span>}>
            <BoardTab board={board} goToFriends={goToFriends} />
          </SectionCard>
          <SectionCard id="manage-friends" title="Manage friends" icon={IconUserPlus} badge={incoming}>
            <div className="p-2">
              <FriendsTab
                data={friends.data}
                refresh={async () => {
                  await friends.refresh()
                  feed.refresh()
                  refreshBoard()
                }}
              />
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
