import { StockNameWithStar } from './WatchlistStar.jsx'
// Chat-style inbox: a conversation list on the left, the full history with one person on the right.
// Backend: GET /messages/threads, GET /messages/thread?with=, POST /messages, POST /messages/read.
// Messages and reactions to each other's trades share one timeline.
import { IconArrowLeft, IconMessageCircle, IconSend } from '@tabler/icons-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { fmtShares, timeAgo } from '../lib/format.js'
import { href, usePoll } from '../lib/hooks.js'
import { MAX_MESSAGE, reactionById } from '../lib/social.js'
import { useStore } from '../lib/store.jsx'
import { UserAvatar } from './social.jsx'
import { Skeleton } from './ui.jsx'
import { noAutofill } from '../lib/autofill.js'

const dayLabel = (iso) => {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(Date.now() - 86_400_000)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

function preview(last) {
  if (!last) return 'Say hi'
  if (last.type === 'reaction') {
    const label = reactionById[last.reaction]?.label ?? last.reaction
    return `${last.mine ? 'You reacted' : 'Reacted'} “${label}” to a ${last.trade.side} of ${last.trade.symbol}`
  }
  return `${last.mine ? 'You: ' : ''}${last.body}`
}

// `active`: the Inbox tab is showing. The conversation list loads either way (so the tab opens
// instantly), but a conversation is only shown while active, because showing one marks it read.
export function ChatInbox({ initialWith = null, active = true }) {
  const { refreshUnread } = useStore()
  const threads = usePoll(() => api.chatThreads().then((d) => d.threads), 6000)
  const [selected, setSelected] = useState(initialWith)
  const list = threads.data
  const refreshThreads = threads.refresh
  const onRead = useCallback(() => {
    refreshThreads()
    refreshUnread()
  }, [refreshThreads, refreshUnread])

  // Open a conversation when asked to from outside (e.g. a friend's "Message" button).
  useEffect(() => {
    if (initialWith) setSelected(initialWith)
  }, [initialWith])

  // On wide screens, open the most recent conversation by default.
  useEffect(() => {
    if (!selected && list?.length && window.matchMedia('(min-width: 768px)').matches) setSelected(list[0].user.username)
  }, [list, selected])

  if (!list) return <Skeleton className="h-[560px] rounded-2xl" />
  if (!list.length) {
    return (
      <div className="px-4 py-14 text-center">
        <IconMessageCircle size={36} stroke={1.5} className="mx-auto text-ink-400" />
        <p className="mt-3 font-medium">No conversations yet</p>
        <p className="mt-1 text-sm text-ink-400">Add a friend, then message them about their trades.</p>
      </div>
    )
  }

  const current = list.find((t) => t.user.username === selected)

  return (
    <div className="grid h-[620px] overflow-hidden rounded-2xl ring-1 ring-ink-700 md:grid-cols-[220px_minmax(0,1fr)]">
      {/* conversation list */}
      <ul className={`overflow-y-auto border-ink-700 bg-ink-950/40 md:block md:border-r ${selected ? 'hidden' : 'block'}`}>
        {list.map((t) => {
          const active = t.user.username === selected
          return (
            <li key={t.user.id}>
              <button
                onClick={() => setSelected(t.user.username)}
                className={`flex w-full cursor-pointer items-center gap-3 px-3 py-3 text-left transition ${active ? 'bg-ink-800' : 'hover:bg-ink-800/50'}`}
              >
                <UserAvatar username={t.user.username} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-sm ${t.unread ? 'font-semibold text-ink-100' : 'font-medium'}`}>@{t.user.username}</span>
                    {t.last && <span className="shrink-0 text-[10px] text-ink-400">{timeAgo(t.last.createdAt)}</span>}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`truncate text-xs ${t.unread ? 'text-ink-100' : 'text-ink-400'}`}>{preview(t.last)}</span>
                    {t.unread > 0 && (
                      <span className="num grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-white">
                        {t.unread > 9 ? '9+' : t.unread}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            </li>
          )
        })}
      </ul>

      {/* conversation */}
      {selected && active ? (
        <Conversation
          key={selected}
          username={selected}
          unread={current?.unread ?? 0}
          onBack={() => setSelected(null)}
          onChange={refreshThreads}
          onRead={onRead}
        />
      ) : (
        <div className="hidden place-items-center text-sm text-ink-400 md:grid">Pick a conversation</div>
      )}
    </div>
  )
}

function Conversation({ username, unread, onBack, onChange, onRead }) {
  const thread = usePoll(() => api.chatThread(username), 4000)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const [pending, setPending] = useState([]) // optimistic messages not yet confirmed
  const scroller = useRef(null)
  const items = thread.data?.items ?? []
  const count = items.length + pending.length

  // Mark read whenever this conversation has unread items from them.
  useEffect(() => {
    if (unread > 0) api.chatRead(username).then(onRead, () => {})
  }, [unread, username, onRead])

  // Stick to the newest message.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [count])

  const send = async (body) => {
    const msg = body.trim()
    if (!msg || sending) return
    setSending(true)
    setError(null)
    const temp = { type: 'message', id: `tmp${Date.now()}`, mine: true, body: msg, createdAt: new Date().toISOString(), pending: true }
    setPending((p) => [...p, temp])
    setText('')
    try {
      await api.sendMessage(username, msg)
      await thread.refresh()
      onChange()
    } catch (e) {
      setError(e.message)
      setText(msg)
    } finally {
      setPending((p) => p.filter((x) => x.id !== temp.id))
      setSending(false)
    }
  }

  const all = [...items, ...pending]
  const friend = thread.data?.friend ?? true
  const lastMineRead = [...items].reverse().find((i) => i.type === 'message' && i.mine)

  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      {/* header */}
      <div className="flex items-center gap-3 border-b border-ink-700 px-3 py-2.5">
        <button onClick={onBack} aria-label="Back to conversations" className="grid size-8 cursor-pointer place-items-center rounded-full text-ink-300 hover:bg-ink-800 md:hidden">
          <IconArrowLeft size={18} />
        </button>
        <UserAvatar username={username} size="sm" />
        <div className="min-w-0 flex-1">
          <a href={href.user(username)} className="block truncate text-sm font-semibold hover:underline">
            @{username}
          </a>
          <div className="text-[10px] text-ink-400">{friend ? 'Friend · tap their name to see their portfolio' : 'No longer friends'}</div>
        </div>
      </div>

      {/* history */}
      <div ref={scroller} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {!thread.data ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="ml-auto h-10 w-1/2" />
          </div>
        ) : all.length === 0 ? (
          <div className="grid h-full place-items-center text-center text-sm text-ink-400">
            <div>
              <UserAvatar username={username} />
              <p className="mt-2">This is the start of your chat with @{username}.</p>
            </div>
          </div>
        ) : (
          all.map((item, i) => {
            const prev = all[i - 1]
            const showDay = !prev || dayLabel(prev.createdAt) !== dayLabel(item.createdAt)
            const sameSender = prev && prev.type === 'message' && item.type === 'message' && prev.mine === item.mine && !showDay
            return (
              <div key={item.id}>
                {showDay && (
                  <div className="my-3 text-center">
                    <span className="rounded-full bg-ink-800 px-3 py-1 text-[10px] uppercase tracking-wider text-ink-400">{dayLabel(item.createdAt)}</span>
                  </div>
                )}
                {item.type === 'reaction' ? (
                  <ReactionEvent item={item} username={username} />
                ) : (
                  <Bubble item={item} username={username} grouped={sameSender} seen={item === lastMineRead && item.read} />
                )}
              </div>
            )
          })
        )}
      </div>

      {/* composer */}
      <div className="border-t border-ink-700 p-2.5">
        {friend ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send(text)
              }}
              className="flex items-center gap-2"
            >
              <input
                {...noAutofill}
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, MAX_MESSAGE))}
                placeholder={`Message @${username}`}
                aria-label={`Message ${username}`}
                className="min-w-0 flex-1 rounded-full bg-ink-800 px-4 py-2.5 text-sm ring-1 ring-ink-600 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-accent"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Send"
                className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-ink-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <IconSend size={17} />
              </button>
            </form>
            <div className="mt-1 flex justify-between px-2 text-[10px] text-ink-400">
              <span>{error && <span className="text-down">{error}</span>}</span>
              <span className="num">
                {text.length}/{MAX_MESSAGE}
              </span>
            </div>
          </>
        ) : (
          <p className="py-2 text-center text-xs text-ink-400">You can only message friends. Add @{username} again to keep chatting.</p>
        )}
      </div>
    </div>
  )
}

function TradeTag({ trade, mine, username }) {
  // On my message, the trade is theirs (I'm commenting on their trade) unless it's my own.
  return (
    <StockNameWithStar symbol={trade.symbol} className="mb-1">
      <a href={href.stock(trade.symbol)} className="text-[10px] text-ink-400 hover:text-ink-100">
        about {mine ? `@${username}'s` : 'your'} {trade.side} of <span className="num">{fmtShares(trade.shares)}</span> {trade.symbol}
      </a>
    </StockNameWithStar>
  )
}

function Bubble({ item, username, grouped, seen }) {
  const mine = item.mine
  return (
    <div className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-0.5' : 'mt-3'}`}>
      {!mine && <div className="w-7 shrink-0">{!grouped && <UserAvatar username={username} size="sm" />}</div>}
      <div className={`flex max-w-[75%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {item.trade && !grouped && <TradeTag trade={item.trade} mine={mine} username={username} />}
        <div
          className={`rounded-2xl px-3.5 py-2 text-sm leading-snug ${
            mine ? 'rounded-br-md bg-accent text-ink-950' : 'rounded-bl-md bg-ink-800 text-ink-100 ring-1 ring-ink-700'
          } ${item.pending ? 'opacity-60' : ''}`}
        >
          {item.body}
        </div>
        <div className="mt-0.5 px-1 text-[10px] text-ink-400">
          {item.pending ? 'Sending…' : clock(item.createdAt)}
          {seen && ' · Seen'}
        </div>
      </div>
    </div>
  )
}

function ReactionEvent({ item, username }) {
  const r = reactionById[item.reaction]
  const Icon = r?.Icon
  return (
    <div className="my-2 flex justify-center">
      <span className="inline-flex max-w-[92%] items-start gap-1.5 rounded-2xl bg-ink-900 px-3 py-1.5 text-center text-[11px] leading-snug text-ink-300 ring-1 ring-ink-700">
        {Icon && <Icon size={13} className="mt-px shrink-0 text-meme-yellow" />}
        <span>
          {item.mine ? 'You' : `@${username}`} reacted <span className="meme-text font-medium">{r?.label ?? item.reaction}</span> to{' '}
          {item.mine ? `@${username}'s` : 'your'} {item.trade.side} of <span className="num">{fmtShares(item.trade.shares)}</span> <StockNameWithStar symbol={item.trade.symbol}><span>{item.trade.symbol}</span></StockNameWithStar>
        </span>
        <span className="shrink-0 text-ink-400">· {clock(item.createdAt)}</span>
      </span>
    </div>
  )
}
