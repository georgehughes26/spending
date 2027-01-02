import { Navigate, NavLink, Route, HashRouter as Router, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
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
import SocialPage from './pages/SocialPage'
import { PageTransition } from './components/motion'
import Wordmark from './components/Wordmark'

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
  social: (
    <svg {...iconProps}>
      <rect x="2.5" y="4" width="15" height="12" rx="2.5" />
      <path d="M8.6 7.5v5l4.1-2.5z" />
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

// Every item's icon wears its area's kit colour (data-area on the link sets it); the page you're on is a lighter
// panel with cream text, like a picked chip.
const navItemClass = ({ isActive }) =>
  `flex items-center gap-3 rounded-[10px] border px-3 py-2.5 text-[15px] font-semibold transition-colors duration-150 [&_svg]:text-gh-accent ${
    isActive
      ? 'border-gh-edge bg-gh-hover text-gh-ink'
      : 'border-transparent text-gh-muted hover:bg-gh-hover hover:text-gh-ink'
  }`

// Which kit colour a page wears: Money (sky blue) for the dashboard, data entry and settings.
const AREAS = { '/resale': 'resale', '/social': 'social', '/health': 'health', '/bets': 'betting', '/greyhounds': 'betting', '/horses': 'betting' }
const areaOf = (path) => AREAS[path] ?? 'money'

// Thumb-reachable bottom tab bar for mobile -- a horizontally scrolling row
// of full nav items (the old mobile treatment) forced multi-word labels to
// wrap mid-word and hid the last tab off-screen with no scroll affordance.
// A fixed bottom bar keeps every destination visible and reachable at once,
// which is the platform-standard mobile nav pattern.
const mobileTabItemClass = ({ isActive }) =>
  `flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors duration-150 [&_svg]:h-5 [&_svg]:w-5 ${
    isActive ? 'text-gh-ink [&_svg]:text-gh-accent' : 'text-gh-faint [&_svg]:text-gh-accent/70'
  }`

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-[1240px] px-4 pt-7 text-[13px] text-gh-faint sm:px-6">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  if (!user.onboarded) return <Navigate to="/onboarding" replace />
  return children
}

function RequireResaleAccess({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-[1240px] px-4 pt-7 text-[13px] text-gh-faint sm:px-6">Loading…</p>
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
  if (loading) return <p className="mx-auto max-w-[1240px] px-4 pt-7 text-[13px] text-gh-faint sm:px-6">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  if (!user.onboarded) return <Navigate to="/onboarding" replace />
  if (!user.running_access) return <Navigate to="/" replace />
  return children
}

function RequireSignedIn({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <p className="mx-auto max-w-[1240px] px-4 pt-7 text-[13px] text-gh-faint sm:px-6">Loading…</p>
  if (!user) return <Navigate to="/signin" replace />
  return children
}

// The sidebar is near-black chrome -- a permanent, app-like frame around the
// content area.
function Shell({ children }) {
  const { user, signOut } = useAuth()
  const { pathname } = useLocation()

  const navItems = (
    <>
      <NavLink to="/" end data-area="money" className={navItemClass}>
        {icons.dashboard} Dashboard
      </NavLink>
      <NavLink to="/entry" data-area="money" className={navItemClass}>
        {icons.entry} Data Entry
      </NavLink>
      {user?.resale_access && (
        <NavLink to="/resale" data-area="resale" className={navItemClass}>
          {icons.resale} Reselling
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/social" data-area="social" className={navItemClass}>
          {icons.social} Social
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/health" data-area="health" className={navItemClass}>
          {icons.health} Health
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/bets" data-area="betting" className={navItemClass}>
          {icons.bets} Bet Tracker
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/greyhounds" data-area="betting" className={navItemClass}>
          {icons.greyhounds} Greyhounds
        </NavLink>
      )}
      {user?.running_access && (
        <NavLink to="/horses" data-area="betting" className={navItemClass}>
          {icons.horses} Horses
        </NavLink>
      )}
    </>
  )

  return (
    <div className="min-h-svh lg:flex" data-area={areaOf(pathname)}>
      {/* Desktop sidebar -- unchanged from before, just scoped to lg+ now
          that mobile has its own top header and bottom tab bar below. */}
      <aside className="sticky top-0 z-10 hidden flex-shrink-0 border-r border-gh-divider bg-gh-page lg:flex lg:h-svh lg:w-64 lg:flex-col lg:justify-between">
        <div className="px-6 pt-7 pb-6">
          <Wordmark className="text-[30px]" />
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-4">{navItems}</nav>
        {user && (
          <div className="border-t border-gh-divider px-4 py-4">
            <button
              type="button"
              onClick={signOut}
              className="flex w-full cursor-pointer items-center gap-3 rounded-[10px] border border-transparent px-3 py-2.5 text-sm font-semibold text-gh-muted transition-colors duration-150 hover:bg-gh-hover hover:text-gh-red"
            >
              {icons.signOut} Sign out
            </button>
          </div>
        )}
      </aside>

      {/* Mobile top header -- wordmark only, nav lives in the bottom tab
          bar so it doesn't compete for the same row. */}
      <header className="sticky top-0 z-10 border-b border-gh-divider bg-gh-page px-4 py-3.5 sm:px-6 lg:hidden">
        <Wordmark className="text-[26px]" />
      </header>

      <div className="min-w-0 flex-1 pb-20 lg:pb-0">{children}</div>

      {/* Mobile bottom tab bar -- fixed, safe-area aware, every destination
          reachable without scrolling or wrapping. */}
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-gh-line bg-gh-page pb-[env(safe-area-inset-bottom)] lg:hidden">
        <NavLink to="/" end data-area="money" className={mobileTabItemClass}>
          {icons.dashboard}
          Home
        </NavLink>
        <NavLink to="/entry" data-area="money" className={mobileTabItemClass}>
          {icons.entry}
          Entry
        </NavLink>
        {user?.resale_access && (
          <NavLink to="/resale" data-area="resale" className={mobileTabItemClass}>
            {icons.resale}
            Reselling
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/social" data-area="social" className={mobileTabItemClass}>
            {icons.social}
            Social
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/health" data-area="health" className={mobileTabItemClass}>
            {icons.health}
            Health
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/bets" data-area="betting" className={mobileTabItemClass}>
            {icons.bets}
            Bets
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/greyhounds" data-area="betting" className={mobileTabItemClass}>
            {icons.greyhounds}
            Dogs
          </NavLink>
        )}
        {user?.running_access && (
          <NavLink to="/horses" data-area="betting" className={mobileTabItemClass}>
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
          path="/social"
          element={
            <PageTransition>
              <RequirePersonalAccess>
                <Shell><SocialPage /></Shell>
              </RequirePersonalAccess>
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
