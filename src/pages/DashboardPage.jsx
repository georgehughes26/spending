import { Link } from 'react-router-dom'
import MonthlyOverviewCard from '../components/MonthlyOverviewCard'
import TotalSavingsCard from '../components/TotalSavingsCard'
import SavingsGoalsCard from '../components/SavingsGoalsCard'
import ContributionsCard from '../components/ContributionsCard'
import NetWorthCard from '../components/NetWorthCard'
import PotsUpdated from '../components/PotsUpdated'
import { FadeInItem, FadeInStagger } from '../components/motion'
import { useAuth } from '../context/AuthContext'
import { useMonthlyEntries } from '../hooks/useMonthlyEntries'
import { useSavingsPots } from '../hooks/useSavingsPots'
import { useWeeklySpending } from '../hooks/useWeeklySpending'
import { LIABILITIES } from '../data/config'
import {
  deriveAssets,
  deriveContributions,
  deriveMonthlyComparison,
  deriveMonthlyOverview,
  deriveNetWorthChange,
  deriveNetWorthHistory,
  deriveSavingsGoals,
  deriveTotalSavingsHistory,
} from '../data/derive'

// Settings lives here rather than in the menu, and shows even while the rest
// of the page is loading or couldn't load.
function Header() {
  return (
    <div className="mb-5 flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold text-zinc-100">Dashboard</h2>
      <Link
        to="/settings"
        className="flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors duration-150 bg-neon-green/15 text-neon-green hover:bg-neon-green/25"
      >
        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="10" cy="10" r="2.8" />
          <path d="M10 2.5v2.2M10 15.3v2.2M17.5 10h-2.2M4.7 10H2.5M15.1 4.9l-1.6 1.6M6.5 13.5l-1.6 1.6M15.1 15.1l-1.6-1.6M6.5 6.5 4.9 4.9" />
        </svg>
        Settings
      </Link>
    </div>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const { entries, loading, error } = useMonthlyEntries(user?.id)
  const { pots, loading: potsLoading } = useSavingsPots(user?.id)

  const currentMonthValue = entries[entries.length - 1]?.month.slice(0, 7)
  const previousMonthValue = entries[entries.length - 2]?.month.slice(0, 7)
  const { weeks: currentWeeks } = useWeeklySpending(user?.id, currentMonthValue)
  const { weeks: previousWeeks } = useWeeklySpending(user?.id, previousMonthValue)

  if (loading || potsLoading) {
    return (
      <main className="mx-auto max-w-7xl px-6 py-6">
        <Header />
        <p className="text-sm text-zinc-400">Loading your data…</p>
      </main>
    )
  }

  if (error) {
    return (
      <main className="mx-auto max-w-7xl px-6 py-6">
        <Header />
        <p className="text-sm text-neon-red">Couldn't load your data: {error}</p>
      </main>
    )
  }

  const monthlyOverview = deriveMonthlyOverview(entries)
  const monthlyComparison = deriveMonthlyComparison(currentWeeks, previousWeeks)
  const savingsGoals = deriveSavingsGoals(entries, pots)
  const contributions = deriveContributions(entries, pots)
  const savingsHistory = deriveTotalSavingsHistory(entries, pots)
  const assets = deriveAssets(entries, pots)
  const netWorthHistory = deriveNetWorthHistory(entries, pots)
  const netWorthChange = deriveNetWorthChange(netWorthHistory)

  return (
    <main className="mx-auto max-w-7xl px-6 py-6">
      <Header />
      <PotsUpdated userId={user?.id} pots={pots} />
      {entries.length === 0 && (
        <p className="mb-5 rounded-lg border border-neon-green/40 bg-neon-green/10 px-4 py-3 text-sm text-neon-green">
          No monthly entries yet. Figures below use your starting balances. Add your first month on the Data Entry page.
        </p>
      )}

      <FadeInStagger className="flex flex-col gap-5">
        <FadeInItem>
          <NetWorthCard assets={assets} liabilities={LIABILITIES} netWorthHistory={netWorthHistory} change={netWorthChange} />
        </FadeInItem>

        {/* A bento mix of spans instead of a uniform grid -- the fuller
            cards (overview, savings history) get more room than the
            lighter ones, so it reads as composed rather than tiled. */}
        <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2"><MonthlyOverviewCard {...monthlyOverview} comparison={monthlyComparison} /></div>
          <SavingsGoalsCard goals={savingsGoals} />
          <ContributionsCard contributions={contributions} />
          <div className="lg:col-span-2"><TotalSavingsCard goals={savingsGoals} history={savingsHistory} /></div>
        </FadeInItem>
      </FadeInStagger>
    </main>
  )
}
