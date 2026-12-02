import { useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/AuthContext'
import { useResaleLog } from '../hooks/useResaleLog'
import { todayStr } from '../lib/health/dates'
import { SPORTS, bySport, isPending, monthName, monthOf, monthsSince, newestFirst, periodRange, runningProfit, summarise, weeklyProfit } from '../lib/bets'
import Card from '../components/Card'
import { FadeInItem, FadeInStagger } from '../components/motion'
import BetHero from '../components/bets/BetHero'
import BetModal from '../components/bets/BetModal'
import { ResultsCard, SportsCard } from '../components/bets/BreakdownCards'
import CalendarCard from '../components/bets/CalendarCard'
import HistoryCard from '../components/bets/HistoryCard'
import PendingCard from '../components/bets/PendingCard'
import { RunningProfitCard, WeeklyProfitCard } from '../components/bets/ProfitCharts'
import { inputClass, MainButton } from '../components/health/parts'

export default function BetsPage() {
  const { user } = useAuth()
  const { entries, loading, error, addEntry, updateEntry, deleteEntry } = useResaleLog(user?.id, 'bets', 'bet_date')
  const [period, setPeriod] = useState('all')
  const [sport, setSport] = useState('all')
  const [calendarMonth, setCalendarMonth] = useState(null)
  const [editing, setEditing] = useState(null) // { bet, settle }, with no bet when adding

  const today = todayStr()
  const all = useMemo(() => [...entries].sort(newestFirst), [entries])
  const pending = useMemo(() => all.filter(isPending), [all])
  const settled = useMemo(() => all.filter((b) => !isPending(b)), [all])
  const months = monthsSince(today)
  const sports = useMemo(() => [...new Set([...SPORTS, ...all.map((b) => b.sport)])], [all])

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

  const save = (fields) => (editing.bet ? updateEntry(editing.bet.id, fields) : addEntry(fields))
  const label = `${period === 'all' ? 'Since 1 December 2026' : monthName(period)}${sport === 'all' ? '' : `, ${sport}`}`
  const add = () => setEditing({})

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-zinc-100">Bet Tracker</h2>
        <MainButton onClick={add}>Add bet</MainButton>
      </div>

      {error && (
        <p className="mb-4 text-sm text-neon-red">
          Couldn't load your bets: {error}. If this says the table is missing, run supabase/migration_bets.sql in the Supabase SQL Editor.
        </p>
      )}
      {loading && all.length === 0 && <p className="text-sm text-zinc-400">Loading your bets…</p>}

      {!loading && !error && all.length === 0 && (
        <Card title="No bets yet">
          <p className="mb-4 text-sm text-zinc-400">Add your first bet and your profit, charts and history will show here.</p>
          <MainButton onClick={add}>Add your first bet</MainButton>
        </Card>
      )}

      {pending.length > 0 && (
        <div className="mb-5">
          <PendingCard bets={pending} onSettle={(bet) => setEditing({ bet, settle: true })} onEdit={(bet) => setEditing({ bet })} />
        </div>
      )}
      {pending.length > 0 && settled.length === 0 && (
        <Card><p className="text-sm text-zinc-400">Your profit and charts will show once you settle a bet.</p></Card>
      )}

      {settled.length > 0 && (
        <FadeInStagger className="flex flex-col gap-5">
          <FadeInItem className="flex flex-wrap gap-3">
            <label className="min-w-0 flex-1 text-sm sm:max-w-52 text-zinc-400">
              <span className="mb-1 block">Period</span>
              <select value={period} onChange={(e) => setPeriod(e.target.value)} className={inputClass}>
                <option value="all">All time</option>
                {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
              </select>
            </label>
            <label className="min-w-0 flex-1 text-sm sm:max-w-52 text-zinc-400">
              <span className="mb-1 block">Sport</span>
              <select value={sport} onChange={(e) => setSport(e.target.value)} className={inputClass}>
                <option value="all">All sports</option>
                {sports.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </FadeInItem>

          <FadeInItem><BetHero summary={view.summary} label={label} /></FadeInItem>

          {view.bets.length === 0 ? (
            <FadeInItem><Card><p className="text-sm text-zinc-400">No bets match these filters.</p></Card></FadeInItem>
          ) : (
            <>
              <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="min-w-0 lg:col-span-2"><RunningProfitCard points={view.points} /></div>
                <ResultsCard bets={view.bets} summary={view.summary} />
              </FadeInItem>
              <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <CalendarCard
                  bets={view.ofSport}
                  month={period === 'all' ? calendarMonth ?? monthOf(today) : period}
                  onMonth={period === 'all' ? setCalendarMonth : null}
                />
                <SportsCard sports={view.sports} />
              </FadeInItem>
              <FadeInItem><WeeklyProfitCard weeks={view.weeks} /></FadeInItem>
              <FadeInItem><HistoryCard key={`${period}-${sport}`} bets={view.bets} onAdd={add} onEdit={(bet) => setEditing({ bet })} /></FadeInItem>
            </>
          )}
        </FadeInStagger>
      )}

      <AnimatePresence>
        {editing && (
          <BetModal
            key={editing.bet?.id ?? 'new'}
            bet={editing.bet}
            settle={editing.settle}
            lastSport={all[0]?.sport}
            onSave={save}
            onDelete={deleteEntry}
            onClose={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
