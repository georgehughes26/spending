import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import PotsUpdated from '../components/PotsUpdated'
import CategoryTrendsCard from '../components/dashboard/CategoryTrendsCard'
import MonthHero from '../components/dashboard/MonthHero'
import NetWorthCard from '../components/dashboard/NetWorthCard'
import PaceCard from '../components/dashboard/PaceCard'
import PotsCard from '../components/dashboard/PotsCard'
import RoadToHouseCard from '../components/dashboard/RoadToHouseCard'
import SavingsRateCard from '../components/dashboard/SavingsRateCard'
import SpendingCard from '../components/dashboard/SpendingCard'
import WhereItWentCard from '../components/dashboard/WhereItWentCard'
import { useAuth } from '../context/AuthContext'
import { useDashboard } from '../hooks/useDashboard'
import { useFixedCosts } from '../hooks/useFixedCosts'
import { useHousePlan } from '../hooks/useHousePlan'
import { useMonthlyEntries } from '../hooks/useMonthlyEntries'
import { usePayments } from '../hooks/usePayments'
import { useSavingsPots } from '../hooks/useSavingsPots'
import { LIABILITIES } from '../data/config'
import { todayStr } from '../lib/health/dates'
import { averagePutIn, categoryTrends, monthForDate, monthPace, netWorth, paceSeries, payPeriod, potDetails, savingsRates, spendingMonths, usualSpending, whereItWent } from '../lib/money/insights'

// The page's frame, in the same look as the other pages.
function Frame({ children }) {
  return <main className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">{children}</main>
}

// Settings lives here rather than in the menu, and shows even while the rest
// of the page is loading or couldn't load. `children` is the line under the title.
function Header({ children }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="gh-display text-[44px] leading-[0.95] font-extrabold sm:text-[52px]">Dashboard</h2>
        {children}
      </div>
      <Link
        to="/settings"
        className="gh-quiet flex min-h-10 items-center gap-2 rounded-full border border-gh-edge px-4 text-[13px] font-semibold text-gh-muted"
      >
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="10" cy="10" r="2.8" />
          <path d="M10 2.5v2.2M10 15.3v2.2M17.5 10h-2.2M4.7 10H2.5M15.1 4.9l-1.6 1.6M6.5 13.5l-1.6 1.6M15.1 15.1l-1.6-1.6M6.5 6.5 4.9 4.9" />
        </svg>
        Settings
      </Link>
    </header>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const { entries, loading, error } = useMonthlyEntries(user?.id)
  const { pots, loading: potsLoading } = useSavingsPots(user?.id)
  const extra = useDashboard(user?.id)
  const fixed = useFixedCosts(user?.id)
  const housePlan = useHousePlan(user?.id)
  const today = todayStr()
  const period = useMemo(() => payPeriod(entries, today), [entries, today])
  const payments = usePayments(user?.id, period.start, period.end)

  const view = useMemo(() => {
    const pace = monthPace({ entries, weeks: extra.weeks, period, today })
    return {
      pace,
      series: paceSeries({ period, weeks: extra.weeks, payments: payments.payments, normal: pace.normal, today }),
      where: whereItWent(payments.payments),
      trends: categoryTrends({ entries, weeks: extra.weeks, period, categories: extra.categories }),
      rates: savingsRates(entries, period),
      worth: netWorth({ entries, pots, liveBalances: extra.liveBalances, liabilities: LIABILITIES }),
      pots: potDetails({ entries, pots, today, month: period.month }),
      spending: spendingMonths(entries, period),
      usual: usualSpending({ entries, weeks: extra.weeks, period }),
    }
  }, [entries, extra, period, today, pots, payments.payments])

  if (loading || potsLoading || extra.loading || fixed.loading || housePlan.loading) {
    return (
      <Frame>
        <Header />
        <p className="text-[13px] text-gh-faint">Loading your data…</p>
      </Frame>
    )
  }

  if (error || extra.error || fixed.error) {
    return (
      <Frame>
        <Header />
        <p className="rounded-xl border border-gh-red/30 bg-gh-red/10 px-4 py-3 text-[13px] text-gh-red">Couldn't load your data: {error ?? extra.error ?? fixed.error}</p>
      </Frame>
    )
  }

  // Opens Data Entry on this month if it has payments to sort, otherwise
  // on the first other month that does.
  const toSortHere = payments.payments.filter((p) => p.status === 'to_sort').length
  const toSort = toSortHere + payments.toSortElsewhere.length
  const firstMonth = toSortHere ? period.month : payments.toSortElsewhere.map((d) => monthForDate(entries, d)).find(Boolean)
  const toSortLink = firstMonth ? `/entry?month=${firstMonth.slice(0, 7)}` : '/entry'

  return (
    <Frame>
      <Header>
        <PotsUpdated userId={user?.id} pots={pots} />
      </Header>
      {entries.length === 0 && (
        <p className="rounded-xl border border-gh-accent/35 bg-gh-accent/8 px-4 py-3 text-[13px] text-gh-accent-soft">
          No months entered yet. Add your first on the Data Entry page.
        </p>
      )}

      <MonthHero pace={view.pace} />

      <RoadToHouseCard
        plan={housePlan}
        pots={view.pots}
        fixedCosts={fixed.activeCosts}
        spending={view.usual}
        averageFor={(potIds) => averagePutIn({ entries, potIds, period })}
        today={today}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2"><PaceCard series={view.series} pace={view.pace} /></div>
        <WhereItWentCard where={view.where} toSort={toSort} toSortLink={toSortLink} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2"><CategoryTrendsCard trends={view.trends} /></div>
        <div className="flex min-w-0 flex-col gap-5">
          <SavingsRateCard rates={view.rates} />
          <SpendingCard spending={view.spending} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <NetWorthCard worth={view.worth} />
        <div className="min-w-0 lg:col-span-2"><PotsCard pots={view.pots} /></div>
      </div>
    </Frame>
  )
}
