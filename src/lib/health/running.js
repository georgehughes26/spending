import { addDays } from './dates'

// The running plan (from George's training plan, 1 Jan 2027): a 5 km time trial on the weekend of 2-3 Jan (week 0),
// then 12 weeks from Mon 4 Jan of two runs a week, intervals (Tuesday) and an easy run (Thursday), with time trials
// in place of the intervals in weeks 6 and 12. The goal is 5 km under 27:00 by week 12.
//
// Runs come from the watch (health_workouts, any type with "run" in it). A week moves on only when both its runs
// count; otherwise the next week repeats it. Times are in seconds, paces in seconds per km.
export const RUN_PLAN = {
  baseline: { from: '2027-01-02', to: '2027-01-03' },
  firstMonday: '2027-01-04',
  goal: 27 * 60,
  maxHr: 198, // or the highest the watch has recorded, if that's more
}

const WEEKS = [
  null, // week 0 is the time trial alone
  { reps: '6 × 1 min / 90 s', intervals: 30, easy: 20 },
  { reps: '8 × 1 min / 90 s', intervals: 35, easy: 22 },
  { reps: '5 × 2 min / 2 min', intervals: 35, easy: 25 },
  { reps: '5 × 1 min / 90 s', intervals: 28, easy: 20 },
  { reps: '6 × 2 min / 2 min', intervals: 39, easy: 27 },
  { tt: true, easy: 30 },
  { reps: '4 × 3 min / 2 min', intervals: 35, easy: 30 },
  { reps: '4 × 2 min / 2 min', intervals: 31, easy: 25 },
  { reps: '5 × 3 min / 2 min', intervals: 40, easy: 32 },
  { reps: '4 × 4 min / 2 min', intervals: 39, easy: 35 },
  { reps: '4 × 5 min / 2 min', intervals: 43, easy: 35 },
  { tt: true, easy: 25 },
]
export const PLAN_WEEKS = WEEKS.length - 1

export const RULES = {
  countsAt: 0.8,          // of the target time
  intervalsHr: [140, 165], // the aim; an average of 135 or more counts
  intervalsFloor: 135,
  easyHr: [125, 150],      // above 150 is "too hard"
  easyPace: [390, 450],    // 6:30-7:30 a km; faster than 6:30 is "too hard"
  ttKm: 5,
}

const dow = (date) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7 // Monday 0

export function clock(seconds) {
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export const zoneOf = (hr, maxHr) => (hr == null || hr < maxHr * 0.5 ? null : Math.min(5, Math.floor((hr / maxHr - 0.5) / 0.1) + 1))

export const isRun = (w) => /run/i.test(w.type ?? '')

function readRun(w) {
  const seconds = Number(w.duration_s) || 0
  const metres = Number(w.distance_m) || 0
  return {
    id: w.activity_id,
    date: w.date,
    time: w.start_time ?? '',
    indoor: /treadmill|indoor|virtual/i.test(w.type ?? ''), // treadmill distance, so its pace, is only a guess
    seconds,
    metres,
    km: Math.round(metres / 10) / 100,
    hr: w.avg_hr == null ? null : Math.round(Number(w.avg_hr)),
    pace: metres > 0 ? seconds / (metres / 1000) : null,
  }
}

function slotsFor(n) {
  if (n === 0) return [{ key: 'tt', kind: 'tt', day: 5, weekend: true }]
  const w = WEEKS[n]
  return [
    w.tt ? { key: 'tt', kind: 'tt', day: 1 } : { key: 'intervals', kind: 'intervals', day: 1, reps: w.reps, minutes: w.intervals },
    { key: 'easy', kind: 'easy', day: 3, minutes: w.easy },
  ]
}

// The 5 km time from a time trial's run: its average pace over 5 km, so a watch stopped a few metres late doesn't
// count against it. `whole` when the run is well over 5 km, so likely has the warm-up in it too.
export function ttTime(run) {
  return { seconds: (run.seconds * RULES.ttKm * 1000) / run.metres, whole: run.km > 5.3 }
}

function tooHard(run) {
  if (run.hr != null && run.hr > RULES.easyHr[1]) return `${run.hr} bpm, over ${RULES.easyHr[1]}`
  if (!run.indoor && run.pace != null && run.pace < RULES.easyPace[0]) return `${clock(run.pace)} a km, faster than ${clock(RULES.easyPace[0])}`
  return null
}

// Whether a run counts for a slot, and if not, why.
export function judge(slot, run) {
  if (slot.kind === 'tt') {
    if (run.indoor) return { counts: false, why: 'On a treadmill: time trials count outdoors' }
    if (run.km < RULES.ttKm) return { counts: false, why: `${run.km.toFixed(2)} of 5 km` }
    return { counts: true }
  }
  const need = slot.minutes * 60 * RULES.countsAt
  if (run.seconds < need) return { counts: false, why: `${clock(run.seconds)} of ${slot.minutes} min, needs ${clock(need)}` }
  if (slot.kind === 'intervals' && (run.hr == null || run.hr < RULES.intervalsFloor)) {
    return { counts: false, why: `${run.hr == null ? 'No heart rate' : `Averaged ${run.hr} bpm`}: needs ${RULES.intervalsFloor} or more` }
  }
  return { counts: true, tooHard: slot.kind === 'easy' ? tooHard(run) : null }
}

// Which of the week's runs is which. Any day counts: the most slots counted wins, then the runs nearest the plan's
// days (intervals Tuesday, easy Thursday), then the fastest time trial. A run that doesn't count is still shown
// against a slot when it's within a day of that slot's day, so a short warm-up isn't taken for the easy run.
function assign(slots, runs) {
  let best = null
  const pick = (i, used, picks) => {
    if (i === slots.length) {
      const judged = picks.map((r, k) => (r == null ? null : { run: r, ...judge(slots[k], r) }))
      if (judged.some((p, k) => p && !p.counts && Math.abs(dow(p.run.date) - slots[k].day) > 1)) return
      const score = [
        judged.filter((p) => p?.counts).length,
        judged.filter(Boolean).length,
        -judged.reduce((t, p, k) => t + (p ? Math.abs(dow(p.run.date) - slots[k].day) : 0), 0),
        -judged.reduce((t, p, k) => t + (p?.counts && slots[k].kind === 'tt' ? ttTime(p.run).seconds : 0), 0),
      ]
      const k = best ? score.findIndex((v, j) => v !== best.score[j]) : -1
      if (!best || (k >= 0 && score[k] > best.score[k])) best = { score, judged }
      return
    }
    pick(i + 1, used, [...picks, null])
    runs.forEach((r, k) => !used.has(k) && pick(i + 1, new Set([...used, k]), [...picks, r]))
  }
  pick(0, new Set(), [])
  const taken = new Set(best.judged.filter(Boolean).map((p) => p.run.id))
  return { picks: best.judged, extras: runs.filter((r) => !taken.has(r.id)) }
}

function weekOf(n, from, to, runs) {
  const slots = slotsFor(n)
  const { picks, extras } = assign(slots, runs.filter((r) => r.date >= from && r.date <= to))
  return {
    n, from, to, extras,
    slots: slots.map((s, i) => ({ ...s, ...(picks[i] ?? {}) })),
    done: picks.every((p) => p?.counts),
  }
}

// workouts: health_workouts rows (runs and anything else). topHr: the highest max heart rate the watch has recorded.
export function runningPlan({ workouts, today, topHr }) {
  const runs = workouts.filter(isRun).map(readRun).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
  const maxHr = Math.max(RUN_PLAN.maxHr, Math.round(Number(topHr) || 0))
  const history = []
  let current = null

  const { from, to } = RUN_PLAN.baseline
  const baseline = weekOf(0, from, to, runs)
  if (today <= to) current = { ...baseline, upcoming: today < from }
  else history.push(baseline)

  // Weeks 1-12 from the first Monday; one whose runs didn't both count is repeated the next week.
  let n = 1
  for (let monday = RUN_PLAN.firstMonday; !current && n <= PLAN_WEEKS; monday = addDays(monday, 7)) {
    const week = weekOf(n, monday, addDays(monday, 6), runs)
    const before = history.at(-1)
    if (before?.n === n) week.repeatOf = before
    if (today <= week.to) current = { ...week, upcoming: today < monday }
    else {
      history.push(week)
      if (week.done) n += 1
    }
  }

  const all = current ? [...history, current] : history
  const doneWeeks = new Set(all.filter((w) => w.done).map((w) => w.n))
  const counted = (key) => all.flatMap((w) => w.slots.filter((s) => s.key === key && s.counts).map((s) => ({ ...s, n: w.n })))

  const trials = Object.fromEntries([0, 6, 12].map((k) => {
    const last = counted('tt').filter((s) => s.n === k).at(-1)
    return [k, last ? { ...ttTime(last.run), run: last.run } : null]
  }))
  const easy = counted('easy')
    .map((s) => s.run)
    .filter((r) => !r.indoor && r.pace != null && r.hr != null && r.hr >= RULES.easyHr[0] && r.hr <= RULES.easyHr[1])

  return {
    maxHr,
    current,
    finished: !current ? history.at(-1)?.to ?? null : null,
    weeks: WEEKS.map((_, k) => ({ n: k, state: current?.n === k ? 'current' : doneWeeks.has(k) ? 'done' : 'ahead' })),
    weeksDone: [...doneWeeks].filter((k) => k > 0).length,
    trials,
    easyPace: easy.length ? { first: easy[0], latest: easy.at(-1), count: easy.length } : null,
  }
}
