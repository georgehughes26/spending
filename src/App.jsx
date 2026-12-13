import { Navigate, NavLink, Route, HashRouter as Router, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { AuthProvider, useAuth } from './context/AuthContext'
import DashboardPage from './pages/DashboardPage'
import DataEntryPage from './pages/DataEntryPage'
import SettingsPage from './pages/SettingsPage'
import SignInPage from './pages/SignInPage'
import OnboardingPage from './pages/OnboardingPage'
import ResalePage from './pages/ResalePage'
import HealthPage from './pages/HealthPage'
import BetsPage from './pages/BetsPage'
import GreyhoundsPage from './pages/GreyhoundsPage'
import HorsesPage from './pages/HorsesPage'
import { PageTransition, tapScale } from './components/motion'

const iconProps = { viewBox: '0 0 20 20', className: 'h-5 w-5 shrink-0', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }

const icons = {
  dashboard: (
    <svg {...iconProps}>
      <rect x="2.5" y="2.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="11" y="2.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="2.5" y="11" width="6.5" height="6.5" rx="1.5" />
      <rect x="11" y="11" width="6.5" height="6.5" rx="1.5" />
    </svg>
  ),
  entry: (
    <svg {...iconProps}>
      <path d="M12 3.5l4.5 4.5-9 9H3v-4.5z" />
      <path d="M10.5 5 15 9.5" />
    </svg>
  ),
  resale: (
    <svg {...iconProps}>
      <path d="M3 3h6l8 8-6 6-8-8z" />
      <circle cx="7" cy="7" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  ),
  health: (
    <svg {...iconProps}>
      <path d="M10 16.5S3 12.4 3 7.6A3.6 3.6 0 0 1 10 6a3.6 3.6 0 0 1 7 1.6c0 4.8-7 8.9-7 8.9z" />
    </svg>
  ),
  bets: (
    <svg {...iconProps}>
      <path d="M2.5 14.5 7.5 9.5l3.2 3.2 6.8-6.8" />
      <path d="M13 5.9h4.5v4.5" />
    </svg>
  ),
  greyhounds: (
    <svg {...iconProps}>
      <circle cx="4.6" cy="9" r="1.5" />
      <circle cx="8" cy="5.2" r="1.5" />
      <circle cx="12" cy="5.2" r="1.5" />
      <circle cx="15.4" cy="9" r="1.5" />
      <path d="M10 10.2c-2.5 0-4.4 2.6-4.4 4.4 0 1.3 1 2 2.2 2 .9 0 1.4-.4 2.2-.4s1.3.4 2.2.4c1.2 0 2.2-.7 2.2-2 0-1.8-1.9-4.4-4.4-4.4z" />
    </svg>
  ),
  horses: (
    <svg {...iconProps}>
      <path d="M5.2 3.5C4 5.2 3.5 7.4 3.5 10a6.5 6.5 0 0 0 13 0c0-2.6-.5-4.8-1.7-6.5" />
      <path d="M8.2 3.5C7.6 5.3 7.3 7.5 7.3 10a2.7 2.7 0 0 0 5.4 0c0-2.5-.3-4.7-.9-6.5" />
      <path d="M5.2 3.5h3M11.8 3.5h3" />
    </svg>
  ),
  signOut: (
    <svg {...iconProps}>
      <path d="M8 3H4.5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1H8" />
      <path d="M12.5 13.5 17 10l-4.5-3.5M17 10H7.5" />
    </svg>
  ),
}

const navItemClass = ({ isActive }) =>
  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-150 ${
    isActive
      ? 'bg-neon-green text-zinc-950'
      : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
  }`

// Thumb-reachable bottom tab bar for mobile -- a horizontally scrolling row
// of full nav items (the old mobile treatment) forced multi-word labels to
// wrap mid-word and hid the last tab off-screen with no scroll affordance.
// A fixed bottom bar keeps every destination visible and reachable at once,
// which is the platform-standard mobile nav pattern.
const mobileTabItemClass = ({ isActive }) =>
  `flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 [&_svg]:h-5 [&_svg]:w-5 ${
    isActive ? 'text-neon-green' : 'text-zinc-500'
  }`

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-7xl px-6 py-6 text-sm text-zinc-400">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  if (!user.onboarded) return <Navigate to="/onboarding" replace />
  return children
}

function RequireResaleAccess({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-7xl px-6 py-6 text-sm text-zinc-400">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  if (!user.onboarded) return <Navigate to="/onboarding" replace />
  if (!user.resale_access) return <Navigate to="/" replace />
  return children
}

// Health and the Bet Tracker are one person's own data, so they're only for
// accounts with the flag. The column is called running_access from the first
// version of the Health idea.
function RequirePersonalAccess({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-7xl px-6 py-6 text-sm text-zinc-400">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  if (!user.onboarded) return <Navigate to="/onboarding" replace />
  if (!user.running_access) return <Navigate to="/" replace />
  return children
}

function RequireSignedIn({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-7xl px-6 py-6 text-sm text-zinc-400">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  return children
}

// The sidebar is near-black chrome -- a permanent, app-like frame around the
// content area.
function Shell({ children }) {
  const { user, signOut } = useAuth()

  const navItems = (
    <>
      <NavLink to="/" end className={navItemClass}>
        {icons.dashboard} Dashboard
      </NavLink>
      <NavLink to="/entry" className={navItemClass}>
        {icons.entry} Data Entry
      </NavLink>
      {user?.resale_access && (
        <NavLink to="/resale" className={navItemClass}>
          {icons.resale} Reselling
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/health" className={navItemClass}>
          {icons.health} Health
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/bets" className={navItemClass}>
          {icons.bets} Bet Tracker
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/greyhounds" className={navItemClass}>
          {icons.greyhounds} Greyhounds
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/horses" className={navItemClass}>
          {icons.horses} Horses
        </NavLink>
      )}
    </>
  )

  return (
    <div className="min-h-svh lg:flex">
      {/* Desktop sidebar -- unchanged from before, just scoped to lg+ now
          that mobile has its own top header and bottom tab bar below. */}
      <aside className="sticky top-0 z-10 hidden flex-shrink-0 bg-zinc-950 lg:flex lg:h-svh lg:w-64 lg:flex-col lg:justify-between">
        <div className="px-6 py-6">
          <h1 className="text-xl font-bold text-neon-green">
            George
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">Smart Spending Management</p>
        </div>
        <nav className="flex flex-1 flex-col gap-1.5 px-4">{navItems}</nav>
        {user && (
          <div className="px-4 pb-6">
            <motion.button {...tapScale}
              type="button"
              onClick={signOut}
              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-400 transition-colors duration-150 hover:bg-white/5 hover:text-neon-red"
            >
              {icons.signOut} Sign out
            </motion.button>
          </div>
        )}
      </aside>

      {/* Mobile top header -- wordmark only, nav lives in the bottom tab
          bar so it doesn't compete for the same row. */}
      <header className="sticky top-0 z-10 bg-zinc-950 px-5 py-4 lg:hidden">
        <h1 className="text-xl font-bold text-neon-green">
          George
        </h1>
      </header>

      <div className="min-w-0 flex-1 pb-20 lg:pb-0">{children}</div>

      {/* Mobile bottom tab bar -- fixed, safe-area aware, every destination
          reachable without scrolling or wrapping. */}
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-white/10 bg-zinc-950 pb-[env(safe-area-inset-bottom)] lg:hidden">
        <NavLink to="/" end className={mobileTabItemClass}>
          {icons.dashboard}
          Dashboard
        </NavLink>
        <NavLink to="/entry" className={mobileTabItemClass}>
          {icons.entry}
          Entry
        </NavLink>
        {user?.resale_access && (
          <NavLink to="/resale" className={mobileTabItemClass}>
            {icons.resale}
            Reselling
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/health" className={mobileTabItemClass}>
            {icons.health}
            Health
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/bets" className={mobileTabItemClass}>
            {icons.bets}
            Bets
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/greyhounds" className={mobileTabItemClass}>
            {icons.greyhounds}
            Dogs
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/horses" className={mobileTabItemClass}>
            {icons.horses}
            Horses
          </NavLink>
        )}
      </nav>
    </div>
  )
}

function AppRoutes() {
  const location = useLocation()
  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route path="/signin" element={<PageTransition><SignInPage /></PageTransition>} />
        <Route
          path="/onboarding"
          element={
            <PageTransition>
              <RequireSignedIn>
                <OnboardingPage />
              </RequireSignedIn>
            </PageTransition>
          }
        />
        <Route
          path="/"
          element={
            <PageTransition>
              <RequireAuth>
                <Shell><DashboardPage /></Shell>
              </RequireAuth>
            </PageTransition>
          }
        />
        <Route
          path="/entry"
          element={
            <PageTransition>
              <RequireAuth>
                <Shell><DataEntryPage /></Shell>
              </RequireAuth>
            </PageTransition>
          }
        />
        <Route
          path="/settings"
          element={
            <PageTransition>
              <RequireAuth>
                <Shell><SettingsPage /></Shell>
              </RequireAuth>
            </PageTransition>
          }
        />
        <Route
          path="/resale"
          element={
            <PageTransition>
              <RequireResaleAccess>
                <Shell><ResalePage /></Shell>
              </RequireResaleAccess>
            </PageTransition>
          }
        />
        <Route
          path="/health"
          element={
            <PageTransition>
              <RequirePersonalAccess>
                <Shell><HealthPage /></Shell>
              </RequirePersonalAccess>
            </PageTransition>
          }
        />
        <Route
          path="/bets"
          element={
            <PageTransition>
              <RequirePersonalAccess>
                <Shell><BetsPage /></Shell>
              </RequirePersonalAccess>
            </PageTransition>
          }
        />
        <Route
          path="/greyhounds"
          element={
            <PageTransition>
              <RequirePersonalAccess>
                <Shell><GreyhoundsPage /></Shell>
              </RequirePersonalAccess>
            </PageTransition>
          }
        />
        <Route
          path="/horses"
          element={
            <PageTransition>
              <RequirePersonalAccess>
                <Shell><HorsesPage /></Shell>
              </RequirePersonalAccess>
            </PageTransition>
          }
        />
      </Routes>
    </AnimatePresence>
  )
}

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </Router>
  )
}
