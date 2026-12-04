import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { FadeInItem, FadeInStagger } from '../components/motion'
import PotsUpdated from '../components/PotsUpdated'
import CategoryTrendsCard from '../components/dashboard/CategoryTrendsCard'
import MonthHero from '../components/dashboard/MonthHero'
import NetWorthCard from '../components/dashboard/NetWorthCard'
import NightsOutCard from '../components/dashboard/NightsOutCard'
import PaceCard from '../components/dashboard/PaceCard'
import PotsCard from '../components/dashboard/PotsCard'
import SavingsRateCard from '../components/dashboard/SavingsRateCard'
import WhereItWentCard from '../components/dashboard/WhereItWentCard'
import { useAuth } from '../context/AuthContext'
import { useDashboard } from '../hooks/useDashboard'
import { useMonthlyEntries } from '../hooks/useMonthlyEntries'
import { usePayments } from '../hooks/usePayments'
import { useSavingsPots } from '../hooks/useSavingsPots'
import { LIABILITIES } from '../data/config'
import { todayStr } from '../lib/health/dates'
import { categoryTrends, monthPace, netWorth, nightsOut, paceSeries, payPeriod, potDetails, savingsRates, whereItWent } from '../lib/money/insights'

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
  const extra = useDashboard(user?.id, Boolean(user?.running_access))
  const today = todayStr()
  const period = useMemo(() => payPeriod(entries, today), [entries, today])
  const payments = usePayments(user?.id, period.start, period.end)

  const view = useMemo(() => {
    const pace = monthPace({ entries, weeks: extra.weeks, period, today, liveBalances: extra.liveBalances, pots })
    return {
      pace,
      series: paceSeries({ period, weeks: extra.weeks, payments: payments.payments, normal: pace.normal, today }),
      where: whereItWent(payments.payments),
      trends: categoryTrends({ entries, weeks: extra.weeks, period, categories: extra.categories }),
      rates: savingsRates(entries, period),
      worth: netWorth({ entries, pots, liveBalances: extra.liveBalances, liabilities: LIABILITIES }),
      pots: potDetails({ entries, pots, today }),
      nights: nightsOut({ entries, weeks: extra.weeks, period, healthDays: extra.healthDays }),
    }
  }, [entries, extra, period, today, pots, payments.payments])

  if (loading || potsLoading || extra.loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <Header />
        <p className="text-sm text-zinc-400">Loading your data…</p>
      </main>
    )
  }

  if (error || extra.error) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <Header />
        <p className="text-sm text-neon-red">Couldn't load your data: {error ?? extra.error}</p>
      </main>
    )
  }

  const toSort = payments.payments.filter((p) => p.status === 'to_sort').length + payments.toSortElsewhere.length
  const showNights = view.nights.some((m) => m.nights > 0)

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Header />
      <PotsUpdated userId={user?.id} pots={pots} />
      {entries.length === 0 && (
        <p className="mb-5 rounded-lg border border-neon-green/40 bg-neon-green/10 px-4 py-3 text-sm text-neon-green">
          No months entered yet. Add your first on the Data Entry page.
        </p>
      )}

      <FadeInStagger className="flex flex-col gap-5">
        <FadeInItem><MonthHero pace={view.pace} /></FadeInItem>

        <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2"><PaceCard series={view.series} pace={view.pace} /></div>
          <WhereItWentCard where={view.where} toSort={toSort} />
        </FadeInItem>

        <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2"><CategoryTrendsCard trends={view.trends} /></div>
          <div className="flex min-w-0 flex-col gap-5">
            <SavingsRateCard rates={view.rates} />
            {showNights && <NightsOutCard months={view.nights} />}
          </div>
        </FadeInItem>

        <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <NetWorthCard worth={view.worth} />
          <div className="min-w-0 lg:col-span-2"><PotsCard pots={view.pots} /></div>
        </FadeInItem>
      </FadeInStagger>
    </main>
  )
}
