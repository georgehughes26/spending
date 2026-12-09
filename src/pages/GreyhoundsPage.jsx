import { useEffect, useMemo, useState } from 'react'
import { useGreyhoundBets, useGreyhoundDays, useGreyhoundRaces } from '../hooks/useGreyhounds'
import { LIVE_START, dailySeries, daysOf, inPeriod, periodOptions, shortDay, tableDays, totals, ukDay } from '../lib/greyhounds'
import Card from '../components/Card'
import { FadeInItem, FadeInStagger } from '../components/motion'
import { inputClass } from '../components/health/parts'
import Scoreboard from '../components/greyhounds/Scoreboard'
import PicksCard from '../components/greyhounds/PicksCard'
import { DailyProfitCard, RunningProfitCard } from '../components/greyhounds/ProfitCharts'
import { BandsCard, BspCard, PriceCard } from '../components/greyhounds/InsightCards'
import ModelCard from '../components/greyhounds/ModelCard'
import BetsView, { BetsIntro } from '../components/greyhounds/BetsView'

const KINDS = [
  { value: 'live', label: 'Live' },
  { value: 'replay', label: 'Replay' },
]

// Picks: every pick with the scoreboard and charts. Bets: only the picks the betting rule takes.
const VIEWS = [
  { value: 'picks', label: 'Picks' },
  { value: 'bets', label: 'Bets' },
]
const VIEW_KEY = 'greyhounds_view'

// The view last chosen on this device. It's only a display choice, so localStorage is enough.
function useSavedView() {
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'bets' ? 'bets' : 'picks'
    } catch {
      return 'picks'
    }
  })
  const choose = (v) => {
    setView(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // private browsing: the choice just isn't remembered
    }
  }
  return [view, choose]
}

function ViewSwitch({ view, onView }) {
  return (
    <div role="group" aria-label="View" className="flex gap-6 border-b border-white/10">
      {VIEWS.map((v) => (
        <button
          key={v.value}
          type="button"
          aria-pressed={view === v.value}
          onClick={() => onView(v.value)}
          className={`-mb-px min-h-11 cursor-pointer border-b-2 px-1 text-sm font-semibold transition-colors duration-150 ${
            view === v.value ? 'border-neon-green text-zinc-100' : 'border-transparent text-zinc-400 hover:text-zinc-100'
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  )
}

// Moves races from "To run" to "Finished" as their start time passes.
function useNow(everyMs = 60 * 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

function ago(time, now) {
  const mins = Math.round((now - Date.parse(time)) / 60000)
  if (!Number.isFinite(mins)) return null
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`
  return `${Math.floor(mins / 1440)} days ago`
}

// When the job last ran and anything it couldn't do.
function JobLine({ job, now }) {
  if (!job) return <p className="mt-1 text-sm text-zinc-400">Waiting for the job's first run.</p>
  const when = ago(job.ran_at, now)
  return (
    <div className="mt-1 text-sm text-zinc-400">
      <p>
        {when ? `Updated ${when}` : 'Updated'}
        {job.official_results_to && ` · Official results to ${shortDay(job.official_results_to)}`}
      </p>
      {job.failed?.length > 0 && (
        <p className="text-neon-yellow">
          The last run had a problem with: {job.failed.join(', ')}. It'll try again on the next run.
        </p>
      )}
    </div>
  )
}

function KindSwitch({ kind, onKind }) {
  return (
    <div role="group" aria-label="Live or replay" className="inline-grid grid-cols-2 gap-1 rounded-xl border border-white/15 p-1">
      {KINDS.map((k) => (
        <button
          key={k.value}
          type="button"
          aria-pressed={kind === k.value}
          onClick={() => onKind(k.value)}
          className={`min-h-9 cursor-pointer rounded-lg px-5 text-sm font-medium transition-colors duration-150 ${
            kind === k.value ? 'bg-neon-green text-zinc-950' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
          }`}
        >
          {k.label}
        </button>
      ))}
    </div>
  )
}

// Why a live day has no Racing Post picks. Racing Post is asked once a day at most.
function rpNote(job, kind, day) {
  if (kind !== 'live' || !job?.ran_at || ukDay(Date.parse(job.ran_at)) !== day) return null
  const said = job.racing_post_today ?? ''
  if (said.startsWith('refused')) return "Racing Post refused today's one request, so there are no Racing Post picks today."
  if (said === 'asked') return "Racing Post didn't answer today's one request, so there are no Racing Post picks today."
  return null
}

export default function GreyhoundsPage() {
  const { days, model, loading, error } = useGreyhoundDays()
  const now = useNow()
  const today = ukDay(now)
  const [picked, setPicked] = useState({ kind: null, period: 'all', day: null })
  const [view, setView] = useSavedView()

  const hasLive = days.some((d) => d.kind === 'live')
  const kind = picked.kind ?? (hasLive || days.length === 0 ? 'live' : 'replay')
  const dayList = useMemo(() => tableDays(days, kind), [days, kind])
  const defaultDay = dayList.includes(today) ? today : dayList[0] ?? null
  const day = picked.day && dayList.includes(picked.day) ? picked.day : defaultDay
  // each view loads only what it shows
  const { races, error: racesError } = useGreyhoundRaces(kind, view === 'picks' ? day : null)
  const { bets, error: betsError } = useGreyhoundBets(kind, view === 'bets' && days.length > 0)

  const counted = useMemo(() => daysOf(days, kind), [days, kind])
  // the last day with a Betfair SP: for replays, where Betfair's historic data ends
  const bspTo = useMemo(() => counted.filter((d) => Number(d.model_bsp_n) > 0 || Number(d.fav_bsp_n) > 0).at(-1)?.day, [counted])
  const periods = useMemo(() => periodOptions(counted), [counted])
  const period = periods.some((p) => p.value === picked.period) ? picked.period : 'all'
  const stats = useMemo(() => {
    const inside = inPeriod(counted, period)
    return {
      total: totals(inside),
      series: dailySeries(inside),
      days: new Set(inside.map((d) => d.day)),
      first: inside[0]?.day,
      last: inside.at(-1)?.day,
    }
  }, [counted, period])

  const setKind = (k) => setPicked({ kind: k, period: 'all', day: null })
  const setPeriod = (p) => setPicked((s) => ({ ...s, kind, period: p }))
  const setDay = (d) => setPicked((s) => ({ ...s, kind, day: d }))

  const job = model?.job
  const test = days.some((d) => d.kind === kind && d.day === day && d.test)
  const liveStart = model?.live_start ?? LIVE_START
  const label =
    period === 'all'
      ? stats.first ? (stats.first === stats.last ? shortDay(stats.first) : `${shortDay(stats.first)} to ${shortDay(stats.last)}`) : ''
      : periods.find((p) => p.value === period)?.label.replace(/^Last/, 'last')
  const { total } = stats

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-5">
        <h2 className="text-lg font-semibold text-zinc-100">Greyhounds</h2>
        {(job || !error) && <JobLine job={job} now={now} />}
      </div>

      {error && (
        <p className="mb-4 text-sm text-neon-red">
          Couldn't load the greyhounds: {error}. If this says gh_days or gh_races is missing, run supabase/migration_greyhounds.sql in the
          Supabase SQL Editor.
        </p>
      )}
      {loading && <p className="text-sm text-zinc-400">Loading the greyhounds…</p>}

      {!loading && !error && days.length === 0 && (
        <Card title="No picks yet">
          <p className="text-sm text-zinc-400">
            The picks, results and charts show here after the Greyhounds job's first run. The steps to set it up are in greyhounds/README.md.
          </p>
        </Card>
      )}

      {days.length > 0 && (
        <FadeInStagger className="flex flex-col gap-5">
          <FadeInItem className="flex flex-col gap-3">
            <ViewSwitch view={view} onView={setView} />
            <div className="flex flex-wrap items-end gap-3">
              <KindSwitch kind={kind} onKind={setKind} />
              {counted.length > 0 && (
                <label className="min-w-0 flex-1 text-sm text-zinc-400 sm:max-w-52">
                  <span className="mb-1 block">Period</span>
                  <select value={period} onChange={(e) => setPeriod(e.target.value)} className={inputClass}>
                    {periods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </label>
              )}
            </div>
            {view === 'bets' ? (
              <BetsIntro kind={kind} today={today} liveStart={liveStart} />
            ) : (
              <p className="text-sm text-zinc-400">
                {kind === 'live'
                  ? `Paper bets only: £1 on each pick at the starting price, against the favourite and Racing Post's pick in the same races. Counting ${today >= liveStart ? 'started' : 'starts'} on ${shortDay(liveStart)}.`
                  : `Each day from ${shortDay(model?.replay_from ?? '2026-10-28')} re-run by a model that hadn't seen that day. Replays are kept apart from the live totals.`}
              </p>
            )}
          </FadeInItem>

          {view === 'bets' && (
            <BetsView
              kind={kind}
              all={bets}
              error={betsError}
              day={day}
              days={dayList}
              onDay={setDay}
              today={today}
              test={test}
              now={now}
              liveStart={liveStart}
              periodDays={stats.days}
              label={label}
              bspTo={bspTo}
            />
          )}

          {view === 'picks' && (total.model.n > 0 ? (
            <>
              <FadeInItem><Scoreboard total={total} kind={kind} label={label} /></FadeInItem>
              <FadeInItem><BspCard bsp={total.bsp} kind={kind} bspTo={bspTo} /></FadeInItem>
            </>
          ) : (
            <FadeInItem>
              <Card>
                <p className="text-sm text-zinc-400">
                  {kind === 'live' && dayList.length === 0
                    ? `No live picks yet. Counting starts on ${shortDay(liveStart)}.`
                    : kind === 'live' && today < liveStart
                      ? "No counted races yet: today's picks are a test."
                      : 'No settled races in this period yet. The totals and charts show once the first results are in.'}
                </p>
              </Card>
            </FadeInItem>
          ))}

          {view === 'picks' && dayList.length > 0 && (
            <FadeInItem>
              <PicksCard
                day={day}
                days={dayList}
                onDay={setDay}
                races={races}
                error={racesError}
                test={test}
                rpNote={rpNote(job, kind, day)}
                now={now}
              />
            </FadeInItem>
          )}

          {view === 'picks' && total.model.n > 0 && (
            <>
              <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="min-w-0 lg:col-span-2"><RunningProfitCard series={stats.series} /></div>
                <BandsCard bands={total.bands} />
              </FadeInItem>
              <FadeInItem className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="min-w-0 lg:col-span-2"><DailyProfitCard series={stats.series} /></div>
                <PriceCard atOpen={total.atOpen} atSp={total.atSp} moves={total.moves} kind={kind} />
              </FadeInItem>
            </>
          )}

          {view === 'picks' && <FadeInItem><ModelCard model={model} /></FadeInItem>}
        </FadeInStagger>
      )}
    </div>
  )
}
