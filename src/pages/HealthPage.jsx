import { useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/AuthContext'
import { useHealth } from '../hooks/useHealth'
import { addDays, datesFrom, dayMonth, mondayOf, todayStr, weekDates } from '../lib/health/dates'
import { weightSeries, weightSummary } from '../lib/health/weight'
import { dayRows, foodSummary } from '../lib/health/days'
import { countedLifts, gymSessions, liftGroups, unlinkedKeys } from '../lib/health/lifts'
import { runningPlan } from '../lib/health/running'
import { Segmented } from '../components/greyhounds/ui'
import { SmallButton } from '../components/bets/parts'
import WeightPanel from '../components/health/WeightCards'
import DayBars from '../components/health/DayBars'
import RecoveryCard from '../components/health/RecoveryCard'
import TodayCard from '../components/health/TodayCard'
import LiftsCard from '../components/health/LiftsCard'
import RunningCard from '../components/health/RunningCard'
import TargetsModal from '../components/health/TargetsModal'
import DaysTable from '../components/health/DaysTable'
import { Strong } from '../components/health/parts'

function ago(time) {
  if (!time) return null
  const mins = Math.round((Date.now() - Date.parse(time)) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`
  return `${Math.floor(mins / 1440)} days ago`
}

function SyncLine({ sync }) {
  const garmin = ago(sync?.garmin_ok_at)
  const mfp = ago(sync?.mfp_ok_at)
  return (
    <>
      <p className="mt-1.5 text-gh-muted">Garmin: {garmin ? `updated ${garmin}` : 'not connected yet'} · MyFitnessPal: {mfp ? `updated ${mfp}` : 'not connected yet'}</p>
      {sync?.garmin_error && <p className="mt-1.5 text-[13px] text-gh-amber">{sync.garmin_error}</p>}
      {sync?.mfp_error && <p className="mt-1.5 text-[13px] text-gh-amber">{sync.mfp_error}</p>}
    </>
  )
}

const RECENT_WEEKS = 2 // this week and the one before as a switch; older weeks in a list beside it

// The week everything below shows, as the Bet Tracker's period: the latest weeks and the whole plan as a switch,
// older weeks in a list.
function WeekPicker({ weeks, thisWeek, week, onWeek }) {
  const name = (m) => (m === thisWeek ? 'This week' : `From ${dayMonth(m)}`)
  const older = weeks.slice(RECENT_WEEKS)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Segmented
        small
        label="Week"
        value={week}
        onChange={onWeek}
        items={[...weeks.slice(0, RECENT_WEEKS).map((m) => ({ value: m, label: name(m) })), { value: 'all', label: 'Whole plan' }]}
      />
      {older.length > 0 && (
        <select
          aria-label="An earlier week"
          value={older.includes(week) ? week : ''}
          onChange={(e) => e.target.value && onWeek(e.target.value)}
          className={`min-h-9 cursor-pointer rounded-lg border bg-transparent px-2.5 text-[13px] font-semibold outline-none [color-scheme:dark] ${
            older.includes(week) ? 'border-[#3A4664] bg-gh-divider text-gh-ink' : 'border-gh-line text-gh-muted'
          }`}
        >
          <option value="">Earlier</option>
          {older.map((m) => <option key={m} value={m}>{name(m)}</option>)}
        </select>
      )}
    </div>
  )
}

// The page's frame in the Greyhounds page's look: the heading, and what's under it.
function Frame({ children }) {
  return (
    <div className="min-h-svh">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">{children}</div>
    </div>
  )
}

const Heading = () => <h2 className="gh-display text-[44px] leading-[0.95] font-extrabold sm:text-[52px]">Health</h2>

// Everything the page shows, from useHealth's data and actions: the page below loads them.
export function HealthView({ health, today }) {
  const { settings, days, exercises, lifts, workouts, runs, topHr, sync, loading, error } = health
  const [picked, setPicked] = useState(null)
  const [editingTargets, setEditingTargets] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshNote, setRefreshNote] = useState(null)

  const thisWeek = mondayOf(today)
  const week = picked ?? thisWeek
  const wholePlan = week === 'all'

  const weeks = useMemo(() => {
    // From the plan's first week. A plan that starts on a Sunday begins with
    // the next day's week, rather than a week that's six days too early.
    const first = settings ? mondayOf(addDays(settings.start_date, 1)) : thisWeek
    const out = [thisWeek]
    for (let m = addDays(thisWeek, -7); m >= first; m = addDays(m, -7)) out.push(m)
    return out
  }, [settings, thisWeek])

  const view = useMemo(() => {
    if (!settings) return null
    const dates = wholePlan ? datesFrom(settings.start_date, today) : weekDates(week)
    const rows = dayRows(days, settings, dates, today)
    return {
      rows,
      food: foodSummary(rows, days.find((d) => d.kcal != null)?.date),
      series: weightSeries(days, settings, dates[0], dates[dates.length - 1], today),
    }
  }, [settings, days, week, wholePlan, today])

  const summary = useMemo(() => (settings ? weightSummary(days, settings, today) : null), [settings, days, today])
  // Only approved gym sessions count. Ones waiting are checked in the Lifts card.
  const counted = useMemo(() => countedLifts(workouts, lifts), [workouts, lifts])
  const groups = useMemo(() => liftGroups(exercises, counted), [exercises, counted])
  const unlinked = useMemo(() => unlinkedKeys(exercises, counted), [exercises, counted])
  const sessions = useMemo(() => gymSessions(workouts, lifts), [workouts, lifts])
  const running = useMemo(() => runningPlan({ workouts: runs ?? [], today, topHr }), [runs, today, topHr])
  const waist = [...days].reverse().find((d) => d.waist_cm != null)

  const refresh = async () => {
    setRefreshing(true)
    setRefreshNote(null)
    // Loading can be too quick to see, so it looks like nothing happened.
    const [changed] = await Promise.all([health.refresh(), new Promise((done) => setTimeout(done, 600))])
    setRefreshing(false)
    if (changed != null) setRefreshNote(changed ? 'New numbers loaded.' : 'Nothing new since the last update.')
  }

  if (loading) {
    return (
      <Frame>
        <Heading />
        <p className="text-sm text-gh-muted">Loading your health data…</p>
      </Frame>
    )
  }

  if (!settings) {
    return (
      <Frame>
        <Heading />
        <p className="max-w-[70ch] text-sm text-gh-muted">
          {error ? `Couldn't load your health data: ${error}. ` : ''}Health isn't set up yet. Follow the steps in HEALTH_SETUP.md.
        </p>
      </Frame>
    )
  }

  const { rows, food } = view
  const num = (n) => n.toLocaleString('en-GB')
  const litres = (ml) => `${(ml / 1000).toFixed(1)} L`
  const bars = { rows, wholePlan }

  return (
    <Frame>
      <header className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-[1_1_320px]">
          <Heading />
          <SyncLine sync={sync} />
          <p role="status" className={refreshNote ? 'mt-1.5 text-[13px] text-gh-soft' : ''}>{refreshNote}</p>
        </div>
        <div className="flex w-full flex-col items-start gap-3 sm:w-auto sm:items-end">
          <div className="flex gap-2">
            <SmallButton onClick={() => setEditingTargets(true)}>Targets</SmallButton>
            <SmallButton onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</SmallButton>
          </div>
          <WeekPicker weeks={weeks} thisWeek={thisWeek} week={week} onWeek={setPicked} />
        </div>
      </header>

      {error && <p className="text-[13px] text-gh-red">Couldn't refresh: {error}</p>}

      <div className="flex flex-wrap gap-5">
        <WeightPanel summary={summary} settings={settings} waist={waist} series={view.series} wholePlan={wholePlan} />
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col" aria-label="Log today or yesterday">
          <TodayCard
            today={today}
            yesterday={addDays(today, -1)}
            days={days}
            settings={settings}
            onWater={health.addWater}
            onWaist={(date, cm) => health.saveDay(date, { waist_cm: cm })}
          />
        </aside>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <DayBars
          {...bars}
          title="Calories"
          note={food.kcal == null ? 'No finished days logged yet.' : <>Average <Strong>{num(food.kcal)}</Strong> against {num(food.kcalTarget)}.{food.missing > 0 && ` ${food.missing} day${food.missing === 1 ? '' : 's'} not logged.`}</>}
          dataKey="kcal"
          missedKey="kcalMissed"
          target={Number(settings.kcal_target)}
          targetOf={(r) => r.kcalTarget}
          format={(v) => `${num(Math.round(v))} kcal`}
          short={(v) => num(Math.round(v))}
          label={(v) => `${(v / 1000).toFixed(1)}k`}
          metText="On target"
          missedText="Over by 100+"
        />
        <DayBars
          {...bars}
          title="Protein"
          note={food.protein == null ? 'No finished days logged yet.' : <>Average <Strong>{food.protein} g</Strong> against {Number(settings.protein_target)} g.</>}
          dataKey="protein"
          missedKey="proteinMissed"
          target={Number(settings.protein_target)}
          format={(v) => `${Math.round(v)} g`}
          short={(v) => `${Math.round(v)}`}
          metText="On target"
          missedText="Under"
        />
        <DayBars
          {...bars}
          title="Water"
          note={food.water == null ? 'No finished days logged yet.' : <>Average <Strong>{litres(food.water)}</Strong> against {litres(Number(settings.water_target_ml))}.</>}
          dataKey="water"
          missedKey="waterMissed"
          target={Number(settings.water_target_ml)}
          format={litres}
          short={(v) => (v / 1000).toFixed(1)}
          metText="On target"
          missedText="Under"
        />
      </div>

      <RecoveryCard rows={rows} wholePlan={wholePlan} onNightOut={(date, out) => health.saveDay(date, { night_out: out })} />

      <DaysTable rows={rows} />

      <LiftsCard
        groups={groups} unlinked={unlinked} exercises={exercises} sessions={sessions}
        onSave={health.saveExercise} onAdd={health.addExercise} onSaveSession={health.saveSession}
      />

      <RunningCard plan={running} today={today} />

      <AnimatePresence>
        {editingTargets && <TargetsModal settings={settings} onSave={health.saveSettings} onClose={() => setEditingTargets(false)} />}
      </AnimatePresence>
    </Frame>
  )
}

export default function HealthPage() {
  const { user } = useAuth()
  const health = useHealth(user?.id)
  return <HealthView health={health} today={todayStr()} />
}
