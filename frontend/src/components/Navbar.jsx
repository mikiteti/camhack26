import { IconBriefcase, IconChartLine, IconLogout, IconNews, IconSparkles, IconTrophy, IconUser, IconUsers } from '@tabler/icons-react'
import { useFlash, useRoute, href } from '../lib/hooks.js'
import { fmtAura } from '../lib/format.js'
import { marketWorth } from '../lib/networth.js'
import { useStore } from '../lib/store.jsx'
import { rankFor } from '../lib/fun.js'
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
  return (
    <span
      className={`num inline-flex items-center gap-2 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 sm:px-3 bg-aura/10 ring-aura/30 ${
        flash === 'up' ? 'animate-flash-up' : flash === 'down' ? 'animate-flash-down' : ''
      }`}
      title={`Net worth: ${fmtAura(netWorth ?? aura)} · Liquid: ${fmtAura(aura)}`}
    >
      <IconSparkles size={15} className="text-aura" aria-hidden />
      <span className="flex flex-col leading-tight">
        <span className="text-[10px] font-normal uppercase tracking-wide text-ink-400">Net worth</span>
        <span className="text-aura sm:text-sm">{fmtAura(netWorth ?? aura)}</span>
      </span>
      <span className="h-6 w-px bg-aura/25 max-sm:hidden" aria-hidden />
      <span className="flex flex-col leading-tight max-sm:hidden">
        <span className="text-[10px] font-normal uppercase tracking-wide text-ink-400">Liquid</span>
        <span className="text-ink-100 sm:text-sm">{fmtAura(aura)}</span>
      </span>
    </span>
  )
}

// One nav link: an icon on phones and tablets, the word from laptop width up.
function NavLink({ l }) {
  return (
    <a
      href={l.to}
      aria-label={l.label}
      title={l.label}
      className={`relative inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm transition lg:px-3 ${
        l.active ? 'bg-ink-800 text-ink-100' : 'text-ink-400 hover:text-ink-100'
      }`}
    >
      {l.icon ?? <l.Icon size={18} className="lg:hidden" aria-hidden />}
      <span className="hidden lg:inline">{l.label}</span>
      {l.badge > 0 && (
        <span
          className="num absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-semibold text-white"
          title={`Unread friend activity (${l.badge})`}
        >
          {l.badge > 9 ? '9+' : l.badge}
        </span>
      )}
    </a>
  )
}

export function Navbar() {
  const { user, aura, portfolio, unread, me, openAuth, logout } = useStore()
  const route = useRoute()
  // Left: every page. Right: your profile and net worth.
  const marketLinks = [
    { label: 'Market', Icon: IconChartLine, to: href.market, active: route.page === 'market' || route.page === 'stock' || route.page === 'list' },
    { label: 'News', Icon: IconNews, to: href.news, active: route.page === 'news' },
    { label: 'Leaderboard', Icon: IconTrophy, to: href.leaderboard, active: route.page === 'leaderboard' },
    { label: 'Friends', Icon: IconUsers, to: href.friends, active: route.page === 'friends', badge: user ? unread : 0 },
    { label: 'Portfolio', Icon: IconBriefcase, to: href.portfolio, active: route.page === 'portfolio', badge: portfolio?.shorts?.filter((p) => p.expiryWarning).length },
  ]
  const youLinks = [
    { label: 'Profile', Icon: IconUser, to: href.profile, active: route.page === 'profile' },
  ]

  return (
    <header className="sticky top-0 z-30 border-b border-ink-800/80 bg-ink-950/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-6">
          <Logo />
          <nav className="flex items-center gap-0.5 lg:gap-1" aria-label="Main">
            {marketLinks.map((l) => (
              <NavLink key={l.to} l={l} />
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3">
          <nav className="flex items-center gap-0.5 lg:gap-1" aria-label="You">
            {youLinks.map((l) =>
              l.label === 'Profile' && user ? (
                // Profile also opens the account menu on hover (who you are, log out).
                <div key={l.to} className="group relative">
                  <NavLink
                    l={{
                      ...l,
                      icon: (
                        <span className="grid size-6 place-items-center rounded-full bg-ink-700 text-xs font-semibold uppercase text-ink-100">
                          {user.username[0]}
                        </span>
                      ),
                    }}
                  />
                  <div className="invisible absolute right-0 top-full z-10 pt-2 opacity-0 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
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
                        <IconUser size={16} /> Edit profile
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
              ) : (
                <NavLink key={l.to} l={l} />
              ),
            )}
          </nav>
          {/* net worth / liquid aura, in the far right corner */}
          {user && (
            <a href={href.portfolio} className="rounded-full">
              <AuraPill aura={aura} netWorth={marketWorth(portfolio)} />
            </a>
          )}
          {user === null && (
            <>
              <Button variant="ghost" className="px-4 py-2 max-md:hidden" onClick={() => openAuth('login')}>
                Log in
              </Button>
              <Button className="px-3 py-2 sm:px-4" onClick={() => openAuth('register')}>
                Sign up
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
