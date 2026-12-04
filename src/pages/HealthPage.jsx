import { useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/AuthContext'
import { useHealth } from '../hooks/useHealth'
import { addDays, datesFrom, dayMonth, mondayOf, todayStr, weekDates } from '../lib/health/dates'
import { weightSeries, weightSummary } from '../lib/health/weight'
import { dayRows, foodSummary } from '../lib/health/days'
import { countedLifts, gymSessions, liftGroups, unlinkedKeys } from '../lib/health/lifts'
import { FadeInItem, FadeInStagger } from '../components/motion'
import { WeightChart, WeightHero } from '../components/health/WeightCards'
import DayBars from '../components/health/DayBars'
import RecoveryCard from '../components/health/RecoveryCard'
import TodayCard from '../components/health/TodayCard'
import LiftsCard from '../components/health/LiftsCard'
import TargetsModal from '../components/health/TargetsModal'
import DaysTable from '../components/health/DaysTable'
import { GhostButton, inputClass, Strong } from '../components/health/parts'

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
    <div className="mt-1 text-sm text-zinc-400">
      <p>Garmin: {garmin ? `updated ${garmin}` : 'not connected yet'} · MyFitnessPal: {mfp ? `updated ${mfp}` : 'not connected yet'}</p>
      {sync?.garmin_error && <p className="text-neon-yellow">{sync.garmin_error}</p>}
      {sync?.mfp_error && <p className="text-neon-yellow">{sync.mfp_error}</p>}
    </div>
  )
}

export default function HealthPage() {
  const { user } = useAuth()
  const health = useHealth(user?.id)
  const { settings, days, exercises, lifts, workouts, sync, loading, error } = health
  const [picked, setPicked] = useState(null)
  const [editingTargets, setEditingTargets] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshNote, setRefreshNote] = useState(null)

  const today = todayStr()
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
  const waist = [...days].reverse().find((d) => d.waist_cm != null)

  const refresh = async () => {
    setRefreshing(true)
    setRefreshNote(null)
    // Loading can be too quick to see, so it looks like nothing happened.
    const [changed] = await Promise.all([health.refresh(), new Promise((done) => setTimeout(done, 600))])
    setRefreshing(false)
    if (changed != null) setRefreshNote(changed ? 'New numbers loaded.' : 'Nothing new since the last update.')
  }

  if (loading) return <p className="mx-auto max-w-6xl px-6 py-6 text-sm text-zinc-400">Loading your health data…</p>

  if (!settings) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-6">
        <h2 className="text-lg font-semibold text-zinc-100">Health</h2>
        <p className="mt-2 text-sm text-zinc-400">
          {error ? `Couldn't load your health data: ${error}. ` : ''}Health isn't set up yet. Follow the steps in HEALTH_SETUP.md.
        </p>
      </div>
    )
  }

  const { rows, food } = view
  const num = (n) => n.toLocaleString('en-GB')
  const litres = (ml) => `${(ml / 1000).toFixed(1)} L`
  const bars = { rows, wholePlan }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Health</h2>
          <SyncLine sync={sync} />
          <p role="status" className="text-sm text-zinc-300">{refreshNote}</p>
        </div>
        <div className="flex gap-2">
          <GhostButton onClick={() => setEditingTargets(true)}>Targets</GhostButton>
          <GhostButton onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</GhostButton>
        </div>
      </div>

      {error && <p className="mb-4 text-sm text-neon-red">Couldn't refresh: {error}</p>}

      <FadeInStagger className="flex flex-col gap-5">
        <FadeInItem>
          {summary
            ? <WeightHero summary={summary} settings={settings} waist={waist} />
            : <p className="text-sm text-zinc-400">No weigh-ins yet.</p>}
        </FadeInItem>

        <FadeInItem>
          <label className="flex items-center gap-3 text-sm text-zinc-400">
            Week
            <span className="w-44">
              <select value={week} onChange={(e) => setPicked(e.target.value)} className={inputClass}>
                {weeks.map((m) => <option key={m} value={m}>{m === thisWeek ? 'This week' : `From ${dayMonth(m)}`}</option>)}
                <option value="all">Whole plan</option>
              </select>
            </span>
          </label>
        </FadeInItem>

        <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2"><WeightChart series={view.series} settings={settings} wholePlan={wholePlan} /></div>
          <TodayCard
            today={today}
            yesterday={addDays(today, -1)}
            days={days}
            settings={settings}
            onWater={health.addWater}
            onWaist={(date, cm) => health.saveDay(date, { waist_cm: cm })}
          />
        </FadeInItem>

        <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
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
        </FadeInItem>

        <FadeInItem>
          <RecoveryCard rows={rows} wholePlan={wholePlan} onNightOut={(date, out) => health.saveDay(date, { night_out: out })} />
        </FadeInItem>

        <FadeInItem><DaysTable rows={rows} /></FadeInItem>

        <FadeInItem>
          <LiftsCard
            groups={groups} unlinked={unlinked} exercises={exercises} sessions={sessions}
            onSave={health.saveExercise} onAdd={health.addExercise} onSaveSession={health.saveSession}
          />
        </FadeInItem>
      </FadeInStagger>

      <AnimatePresence>
        {editingTargets && <TargetsModal settings={settings} onSave={health.saveSettings} onClose={() => setEditingTargets(false)} />}
      </AnimatePresence>
    </div>
  )
}
