import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/AuthContext'
import { useResaleLog } from '../hooks/useResaleLog'
import { todayStr } from '../lib/health/dates'
import { SPORTS, bySport, isPending, monthOf, monthsSince, newestFirst, periodRange, runningProfit, summarise, totalStaked, weeklyProfit } from '../lib/bets'
import { MoneyProvider, Panel } from '../components/greyhounds/ui'
import BetHero from '../components/bets/BetHero'
import BetModal from '../components/bets/BetModal'
import { ResultsCard, SportsCard } from '../components/bets/BreakdownCards'
import CalendarCard from '../components/bets/CalendarCard'
import HistoryCard from '../components/bets/HistoryCard'
import PendingCard from '../components/bets/PendingCard'
import { WeeklyProfitCard } from '../components/bets/ProfitCharts'
import { MainButton } from '../components/bets/parts'
import { IN_POUNDS } from '../components/bets/look'
import '../components/greyhounds/greyhounds.css'

// The Greyhounds and Horses pages' look and faces (GREYHOUNDS_UI_HANDOVER.md), loaded when the page first opens.
const FONTS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;600&display=swap'

function useFonts() {
  useEffect(() => {
    if (document.getElementById('gh-fonts')) return
    const link = document.createElement('link')
    link.id = 'gh-fonts'
    link.rel = 'stylesheet'
    link.href = FONTS
    document.head.appendChild(link)
  }, [])
}

// Everything the page shows, from the bets it's given: the page below loads them, and it can be shown with any.
export function BetsView({ entries, loading, error, today, onAdd, onUpdate, onDelete }) {
  const [period, setPeriod] = useState('all')
  const [sport, setSport] = useState('all')
  const [calendarMonth, setCalendarMonth] = useState(null)
  const [editing, setEditing] = useState(null) // { bet, settle }, with no bet when adding

  const all = useMemo(() => [...entries].sort(newestFirst), [entries])
  const pending = useMemo(() => all.filter(isPending), [all])
  const settled = useMemo(() => all.filter((b) => !isPending(b)), [all])
  const months = monthsSince(today)
  const sports = useMemo(() => [...new Set([...SPORTS, ...all.map((b) => b.sport)])], [all])
  // the bet put in most recently, whatever its date: a new one starts on its sport and date
  const lastAdded = useMemo(() => all.reduce((a, b) => (!a || (b.created_at ?? '') > (a.created_at ?? '') ? b : a), null), [all])

  const view = useMemo(() => {
    const [from, to] = periodRange(period, today)
    const ofSport = settled.filter((b) => sport === 'all' || b.sport === sport)
    const bets = ofSport.filter((b) => b.bet_date >= from && b.bet_date <= to)
    return {
      bets,
      ofSport,
      summary: summarise(bets),
      points: runningProfit(bets, from, to),
      weeks: weeklyProfit(bets, from, to),
      sports: bySport(bets),
    }
  }, [settled, period, sport, today])

  const save = (fields) => (editing.bet ? onUpdate(editing.bet.id, fields) : onAdd(fields))
  const add = () => setEditing({})
  const edit = (bet) => setEditing({ bet })

  return (
    <MoneyProvider value={IN_POUNDS}>
      <div className="gh min-h-svh">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-[1_1_320px]">
              <h2 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Bet Tracker</h2>
              <p className="mt-1.5 text-[#9BA1AE]">Your own bets, in £ · tracked from 1 Dec 2026</p>
            </div>
            <MainButton onClick={add}>Add bet</MainButton>
          </div>

          {error && (
            <p className="text-sm text-[#FF7A7A]">
              Couldn't load your bets: {error}. If this says the table is missing, run supabase/migration_bets.sql in the Supabase SQL Editor.
            </p>
          )}
          {loading && all.length === 0 && <p className="text-sm text-[#9BA1AE]">Loading your bets…</p>}

          {!loading && !error && all.length === 0 && (
            <Panel className="p-[22px]">
              <h2 className="gh-display text-xl font-semibold">No bets yet</h2>
              <p className="mt-1.5 mb-4 max-w-[65ch] text-[13px] text-[#9BA1AE]">Add your first bet and your profit, charts and history will show here.</p>
              <MainButton onClick={add}>Add your first bet</MainButton>
            </Panel>
          )}

          {all.length > 0 && (
            <div className="flex flex-wrap gap-5">
              {settled.length > 0 ? (
                <BetHero
                  summary={view.summary}
                  points={view.points}
                  period={period}
                  onPeriod={setPeriod}
                  months={months}
                  sport={sport}
                  onSport={setSport}
                  sports={sports}
                  pendingCount={pending.length}
                  pendingStaked={totalStaked(pending)}
                />
              ) : (
                <Panel className="flex-[999_1_640px] p-5 sm:p-6">
                  <h2 className="gh-display text-xl font-semibold">Profit and loss</h2>
                  <p className="mt-1.5 text-[13px] text-[#9BA1AE]">Your profit and charts will show once you settle a bet.</p>
                </Panel>
              )}
              <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-5" aria-label="Pending and results">
                <PendingCard bets={pending} onSettle={(bet) => setEditing({ bet, settle: true })} onEdit={edit} />
                {view.bets.length > 0 && <ResultsCard bets={view.bets} summary={view.summary} />}
              </aside>
            </div>
          )}

          {view.bets.length > 0 && (
            <>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <CalendarCard
                  bets={view.ofSport}
                  month={period === 'all' ? calendarMonth ?? monthOf(today) : period}
                  onMonth={period === 'all' ? setCalendarMonth : null}
                />
                <SportsCard sports={view.sports} />
              </div>
              <WeeklyProfitCard weeks={view.weeks} />
              <HistoryCard key={`${period}-${sport}`} bets={view.bets} onAdd={add} onEdit={edit} />
            </>
          )}
        </div>

        <AnimatePresence>
          {editing && (
            <BetModal
              key={editing.bet?.id ?? 'new'}
              bet={editing.bet}
              settle={editing.settle}
              last={lastAdded}
              onSave={save}
              onDelete={onDelete}
              onClose={() => setEditing(null)}
            />
          )}
        </AnimatePresence>
      </div>
    </MoneyProvider>
  )
}

export default function BetsPage() {
  useFonts()
  const { user } = useAuth()
  const { entries, loading, error, addEntry, updateEntry, deleteEntry } = useResaleLog(user?.id, 'bets', 'bet_date')
  return (
    <BetsView
      entries={entries}
      loading={loading}
      error={error}
      today={todayStr()}
      onAdd={addEntry}
      onUpdate={updateEntry}
      onDelete={deleteEntry}
    />
  )
}
