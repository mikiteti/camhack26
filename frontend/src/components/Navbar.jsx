import { IconBriefcase, IconChartLine, IconLogout, IconSparkles, IconTrophy, IconUser, IconUsers } from '@tabler/icons-react'
import { useFlash, useRoute, href } from '../lib/hooks.js'
import { fmtAura } from '../lib/format.js'
import { useStore } from '../lib/store.jsx'
import { LOW_AURA, lowAuraQuip, rankFor } from '../lib/fun.js'
import { Button, RankBadge } from './ui.jsx'

function Logo() {
  return (
    <a href={href.market} className="shrink-0 max-sm:hidden" aria-label="ÂuraFarm home">
      <img
        src="/aurafarm_transparent.png"
        alt=""
        width={1300}
        height={500}
        className="theme-logo h-auto w-[7.8rem] lg:w-[10.4rem]"
      />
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
      title={`${low ? `${lowAuraQuip}. ` : ''}Net worth: ${fmtAura(netWorth ?? aura)} · Liquid: ${fmtAura(aura)}`}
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
              <a href={href.portfolio} className="rounded-full"><AuraPill aura={aura} netWorth={portfolio?.netWorth} /></a>
              <div className="group relative">
                <a
                  href={href.profile}
                  aria-label="Your profile"
                  className={`grid size-9 cursor-pointer place-items-center rounded-full bg-ink-800 text-sm font-semibold uppercase ring-1 ${route.page === 'profile' ? 'ring-accent' : 'ring-ink-600'}`}
                >
                  {user.username[0]}
                </a>
                <div className="invisible absolute right-0 top-full pt-2 opacity-0 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                  <div className="w-56 rounded-xl bg-ink-800 p-1.5 ring-1 ring-ink-600">
                    <div className="space-y-1.5 px-3 py-2 text-xs text-ink-400">
                      <div>
                        Signed in as <span className="font-medium text-ink-100">{user.displayName || `@${user.username}`}</span>
                      </div>
                      <RankBadge rank={rankFor(me)} />
                    </div>
                    <a
                      href={href.profile}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink-300 hover:bg-ink-700 hover:text-ink-100"
                    >
                      <IconUser size={16} /> Profile
                    </a>
                    <button
                      onClick={logout}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink-300 hover:bg-ink-700 hover:text-ink-100"
                    >
                      <IconLogout size={16} /> Log out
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
