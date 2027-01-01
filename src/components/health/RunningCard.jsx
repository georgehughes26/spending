import { Panel } from '../greyhounds/ui'
import { addDays, dayMonth, weekday } from '../../lib/health/dates'
import { PLAN_WEEKS, RULES, RUN_PLAN, clock, ttTime, zoneOf } from '../../lib/health/running'
import { PartLabel, Title } from './look'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const NAME = { tt: '5\u00a0km time trial', intervals: 'Intervals', easy: 'Easy run' }
const span = ([a, b]) => `${a}–${b}`

function range(from, to) {
  return from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${dayMonth(to)}` : `${dayMonth(from)} – ${dayMonth(to)}`
}

function target(slot) {
  if (slot.kind === 'tt') return 'Outdoors. Warm up first, then start a new run for the 5\u00a0km.'
  if (slot.kind === 'intervals') return `${slot.reps} · ${slot.minutes} min · ${span(RULES.intervalsHr)} bpm`
  return `${slot.minutes} min · ${clock(RULES.easyPace[0])}–${clock(RULES.easyPace[1])} a km · ${span(RULES.easyHr)} bpm`
}

// What the watch says about the run that fills a slot.
function facts(slot, run, maxHr) {
  const bits = [`${weekday(run.date)} ${dayMonth(run.date)}`]
  if (slot.kind === 'tt' && slot.counts) {
    const t = ttTime(run)
    bits.push(t.whole ? `about ${clock(t.seconds)} for 5\u00a0km, from a ${run.km.toFixed(2)} km run` : `${clock(t.seconds)} for 5\u00a0km`)
  } else {
    bits.push(`${Math.floor(run.seconds / 60)} min`)
    if (!run.indoor && run.pace != null) bits.push(`${clock(run.pace)} a km`)
  }
  if (run.hr != null) {
    const zone = zoneOf(run.hr, maxHr)
    bits.push(`${run.hr} bpm${zone ? `, zone ${zone}` : ''}`)
  }
  if (run.indoor) bits.push('treadmill')
  return bits.join(' · ')
}

function Status({ slot, week, today }) {
  if (slot.counts) return <span className="font-semibold text-gh-green">Done</span>
  if (slot.run) return <span className="font-semibold text-gh-amber">Doesn't count</span>
  const due = slot.weekend ? today >= week.from && today <= week.to : addDays(week.from, slot.day) === today
  return due ? <span className="font-semibold text-gh-amber">Today</span> : <span className="text-gh-faint">To do</span>
}

function Slot({ slot, week, today, maxHr }) {
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <p>
          <span className="font-semibold text-gh-ink">{NAME[slot.kind]}</span>
          <span className="text-gh-faint"> · {slot.weekend ? 'Sat or Sun' : DAYS[slot.day]}</span>
        </p>
        <Status slot={slot} week={week} today={today} />
      </div>
      <p className="mt-0.5 text-[13px] text-gh-muted">{target(slot)}</p>
      {slot.run && <p className="gh-num mt-1 text-[13px] text-gh-soft">{facts(slot, slot.run, maxHr)}</p>}
      {slot.why && <p className="mt-0.5 text-[13px] text-gh-amber">{slot.why}</p>}
      {slot.tooHard && <p className="mt-0.5 text-[13px] text-gh-amber">Too hard: {slot.tooHard}. Keep easy runs easy.</p>}
    </li>
  )
}

const STATE = { done: 'done', current: 'this week', ahead: 'to come' }

// Weeks 0 to 12 in a row: done ones filled, this week outlined.
function Weeks({ weeks, done }) {
  const look = {
    done: 'border-gh-accent bg-gh-accent text-gh-on-accent',
    current: 'border-gh-accent text-gh-ink',
    ahead: 'border-transparent bg-gh-inset text-gh-faint',
  }
  return (
    <div>
      <ol className="grid grid-cols-13 gap-1">
        {weeks.map((w) => (
          <li key={w.n} className={`gh-num flex h-7 items-center justify-center rounded-[3px] border text-[11px] font-bold ${look[w.state]}`}>
            <span aria-hidden="true">{w.n}</span>
            <span className="sr-only">Week {w.n}: {STATE[w.state]}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[13px] text-gh-muted"><span className="gh-num font-semibold text-gh-ink">{done} of {PLAN_WEEKS}</span> weeks done</p>
    </div>
  )
}

function Trials({ plan }) {
  const over0 = plan.current?.n !== 0
  const latest = [12, 6, 0].map((k) => plan.trials[k]).find(Boolean)
  return (
    <section>
      <PartLabel>5&nbsp;km time trial</PartLabel>
      <dl className="mt-2 grid grid-cols-3 gap-2">
        {[0, 6, 12].map((k) => {
          const t = plan.trials[k]
          return (
            <div key={k} className="min-w-0 rounded-xl bg-gh-inset px-3 py-2.5">
              <dt className="text-xs text-gh-muted">Week {k}</dt>
              <dd className="mt-1">
                {t
                  ? <span className="gh-num text-[22px] leading-[1.1] font-semibold text-gh-ink">{t.whole && '≈'}{clock(t.seconds)}</span>
                  : <span className={`text-[13px] ${k === 0 && over0 ? 'text-gh-red' : 'text-gh-faint'}`}>{k === 0 && over0 ? 'Missed' : 'Not yet'}</span>}
              </dd>
            </div>
          )
        })}
      </dl>
      <p className="mt-2 text-[13px] text-gh-muted">
        Goal: under {clock(RUN_PLAN.goal)} by week {PLAN_WEEKS}.
        {latest && latest.seconds < RUN_PLAN.goal && <span className="font-semibold text-gh-green"> Goal hit.</span>}
      </p>
    </section>
  )
}

function EasyPace({ pace }) {
  const range = `${span(RULES.easyHr)}\u00a0bpm`
  if (!pace) {
    return (
      <section>
        <PartLabel>Easy pace at {range}</PartLabel>
        <p className="mt-2 text-[13px] text-gh-muted">Shows after an outdoor easy run averaging {range}.</p>
      </section>
    )
  }
  const { first, latest, count } = pace
  const gain = Math.round(first.pace - latest.pace)
  return (
    <section>
      <PartLabel>Easy pace at {range}</PartLabel>
      <p className="mt-2">
        <span className="gh-num text-[22px] leading-[1.1] font-semibold text-gh-ink">{clock(latest.pace)}</span>
        <span className="text-[13px] text-gh-muted"> a km, {dayMonth(latest.date)}</span>
      </p>
      <p className="mt-1 text-[13px] text-gh-muted">
        {count === 1 && 'Your first. Faster at the same heart rate means fitter.'}
        {count > 1 && gain > 0 && <><span className="font-semibold text-gh-green">{gain} s a km faster</span> than {dayMonth(first.date)} ({clock(first.pace)})</>}
        {count > 1 && gain < 0 && <><span className="font-semibold text-gh-red">{-gain} s a km slower</span> than {dayMonth(first.date)} ({clock(first.pace)})</>}
        {count > 1 && gain === 0 && <>The same as {dayMonth(first.date)}</>}
      </p>
    </section>
  )
}

// The running plan: this week's runs against the plan, then the time trials and easy pace.
export default function RunningCard({ plan, today }) {
  const week = plan.current
  const heading = !week ? `Finished ${dayMonth(plan.finished)}`
    : week.n === 0 ? `Week 0 · ${range(week.from, week.to)}`
      : `Week ${week.n} of ${PLAN_WEEKS}${week.repeatOf ? ', again' : ''} · ${range(week.from, week.to)}`
  const missed = week?.repeatOf?.slots.filter((s) => !s.counts).map((s) => NAME[s.kind].toLowerCase())

  return (
    <Panel className="p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Title>Running</Title>
        <p className="gh-num text-[13px] text-gh-muted">{heading}</p>
      </div>
      <Weeks weeks={plan.weeks} done={plan.weeksDone} />

      <div className="mt-5 grid gap-x-10 gap-y-6 border-t border-gh-divider pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <section className="min-w-0">
          <PartLabel>{!week ? 'The plan' : week.n === 0 ? 'This weekend' : 'This week'}</PartLabel>
          {!week && <p className="mt-2 text-sm text-gh-soft">All {PLAN_WEEKS} weeks done. Well run.</p>}
          {missed?.length > 0 && (
            <p className="mt-2 text-[13px] text-gh-soft">
              <span className="font-semibold text-gh-amber">Repeat week.</span> Last week's {missed.join(' and ')} didn't count, so week {week.n} goes again.
            </p>
          )}
          {week && (
            <ul className="mt-1 divide-y divide-gh-divider">
              {week.slots.map((s) => <Slot key={s.key} slot={s} week={week} today={today} maxHr={plan.maxHr} />)}
            </ul>
          )}
          {week?.extras.length > 0 && (
            <p className="gh-num text-xs text-gh-faint">
              Other runs: {week.extras.map((r) => `${weekday(r.date)} ${Math.floor(r.seconds / 60)} min`).join(', ')}
            </p>
          )}
          <p className="mt-3 max-w-[70ch] text-[13px] text-gh-muted">
            A run counts at {RULES.countsAt * 100}% of its time, and intervals need an average of {RULES.intervalsFloor} bpm or more.
            If one doesn't count, the next week repeats the week. Zones use a max heart rate of {plan.maxHr}.
          </p>
        </section>

        <div className="flex min-w-0 flex-col gap-6">
          <Trials plan={plan} />
          <EasyPace pace={plan.easyPace} />
        </div>
      </div>
    </Panel>
  )
}
