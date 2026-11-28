import { IconBriefcase, IconChartLine, IconDeviceGamepad2, IconRocket, IconSparkles, IconTrophy, IconUsers } from '@tabler/icons-react'
import { LevelChip } from './game.jsx'
import { useFlash, useRoute, href } from '../lib/hooks.js'
import { fmtAura } from '../lib/format.js'
import { useStore } from '../lib/store.jsx'
import { LOW_AURA, lowAuraQuip, rankFor } from '../lib/fun.js'
import { Button, RankBadge } from './ui.jsx'

function Logo() {
  return (
    <a href={href.market} className="flex items-center gap-2.5 max-sm:hidden" aria-label="MemeX home">
      <span className="grid size-8 place-items-center rounded-lg bg-ink-800 ring-1 ring-ink-600">
        <IconRocket size={18} stroke={2} className="text-accent" />
      </span>
      <span className="hidden text-[15px] font-semibold tracking-tight sm:inline">
        Meme<span className="text-signal">X</span>
      </span>
    </a>
  )
}

// Net worth (liquid aura + holdings at current prices) up front, liquid aura beside it.
function AuraPill({ aura, netWorth }) {
  const flash = useFlash(netWorth ?? aura)
  const low = aura != null && aura < LOW_AURA
  return (
    <span
      className={`num inline-flex items-center gap-2 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 sm:px-3 ${
        low ? 'animate-pulse bg-down/15 ring-down/40' : 'bg-aura/10 ring-aura/30'
      } ${
        flash === 'up' ? 'animate-flash-up' : flash === 'down' ? 'animate-flash-down' : ''
      }`}
      title={`${low ? `${lowAuraQuip}. ` : ''}Net worth: ${fmtAura(netWorth ?? aura)} aura · Liquid: ${fmtAura(aura)} aura`}
    >
      <IconSparkles size={15} className="text-aura" aria-hidden />
      <span className="flex flex-col leading-tight">
        <span className="text-[10px] font-normal uppercase tracking-wide text-ink-400">Net worth</span>
        <span className="text-aura sm:text-sm">{fmtAura(netWorth ?? aura)}</span>
      </span>
      <span className="h-6 w-px bg-aura/25 max-sm:hidden" aria-hidden />
      <span className="flex flex-col leading-tight max-sm:hidden">
        <span className="text-[10px] font-normal uppercase tracking-wide text-ink-400">Liquid</span>
        <span className={`sm:text-sm ${low ? "text-down" : "text-ink-100"}`}>{fmtAura(aura)}</span>
      </span>
    </span>
  )
}

export function Navbar() {
  const { user, aura, portfolio, unread, me, openAuth, logout } = useStore()
  const route = useRoute()
  const links = [
    { label: 'Market', Icon: IconChartLine, to: href.market, active: route.page === 'market' || route.page === 'stock' },
    { label: 'Portfolio', Icon: IconBriefcase, to: href.portfolio, active: route.page === 'portfolio' },
    { label: 'Leaderboard', Icon: IconTrophy, to: href.leaderboard, active: route.page === 'leaderboard' },
    { label: 'Friends', Icon: IconUsers, to: href.friends, active: route.page === 'friends', badge: user ? unread : 0 },
    { label: 'Play', Icon: IconDeviceGamepad2, to: href.play, active: route.page === 'play' },
  ]

  return (
    <header className="sticky top-0 z-30 border-b border-ink-800/80 bg-ink-950/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-6">
          <Logo />
          <nav className="flex items-center gap-0.5 sm:gap-1">
            {links.map((l) => (
              <a
                key={l.to}
                href={l.to}
                aria-label={l.label}
                title={l.label}
                className={`relative inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm transition sm:px-3 ${
                  l.active ? 'bg-ink-800 text-ink-100' : 'text-ink-400 hover:text-ink-100'
                }`}
              >
                {/* icons on phones, words from tablet width up */}
                <l.Icon size={18} className="sm:hidden" aria-hidden />
                <span className="hidden sm:inline">{l.label}</span>
                {l.badge > 0 && (
                  <span
                    className="num absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-white"
                    title={`Unread friend activity (${l.badge})`}
                  >
                    {l.badge > 9 ? '9+' : l.badge}
                  </span>
                )}
              </a>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {user === undefined ? null : user ? (
            <>
              <LevelChip />
              <a href={href.portfolio} className="rounded-full"><AuraPill aura={aura} netWorth={portfolio?.netWorth} /></a>
              <div className="group relative">
                <button className="grid size-9 cursor-pointer place-items-center rounded-full bg-ink-800 text-sm font-semibold uppercase ring-1 ring-ink-600">
                  {user.username[0]}
                </button>
                <div className="invisible absolute right-0 top-full pt-2 opacity-0 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                  <div className="w-56 rounded-xl bg-ink-800 p-1.5 ring-1 ring-ink-600">
                    <div className="space-y-1.5 px-3 py-2 text-xs text-ink-400">
                      <div>
                        Signed in as <span className="font-medium text-ink-100">@{user.username}</span>
                      </div>
                      <RankBadge rank={rankFor(me)} />
                    </div>
                    <button
                      onClick={logout}
                      className="w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm text-ink-300 hover:bg-ink-700 hover:text-ink-100"
                    >
                      Log out
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <Button variant="ghost" className="px-4 py-2 max-sm:hidden" onClick={() => openAuth('login')}>
                Log in
              </Button>
              <Button className="px-4 py-2" onClick={() => openAuth('register')}>
                Sign up
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
