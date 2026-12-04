import { addDays, datesFrom, dayMonth, mondayOf, weekday } from './dates.js'
import { averageOf, dayRows, foodSummary } from './days.js'
import { kgText, liftGroups, liftText, readableKey, unlinkedKeys } from './lifts.js'
import { average7, weightSummary } from './weight.js'

const NONE = 'not in the app'
const whole = (v) => Math.round(v).toLocaleString('en-GB')
const kg = (v) => `${v.toFixed(1)} kg`
const grams = (v) => `${whole(v)} g`
const litres = (ml) => `${(ml / 1000).toFixed(1)} L`
const day = (date) => `${weekday(date)} ${dayMonth(date)}`
const hoursMins = (h) => {
  const mins = Math.round(h * 60)
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}
const show = (v, format = whole) => (v == null ? NONE : format(v))

const ukFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
const ukDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' })

function weightLines(days, settings, today) {
  const s = weightSummary(days, settings, today)
  const waist = [...days].reverse().find((d) => d.waist_cm != null)
  const waistLine = `Waist: ${waist ? `${Number(waist.waist_cm)} cm (${day(waist.date)})` : NONE}`
  if (!s) return ['No weigh-ins yet', waistLine]
  const change = s.change == null ? '' : `${s.change <= 0 ? 'losing' : 'gaining'} ${kg(Math.abs(s.change))} a week over the last 4 weeks. `
  return [
    `Latest weigh-in: ${kg(s.latest.kg)} (${s.latest.date === today ? 'today' : `${day(s.latest.date)}, none today`})`,
    `7-day average: ${kg(s.average)}`,
    `Lost since the start (${kg(Number(settings.start_weight))}): ${kg(s.lost)}`,
    `Left to ${Number(settings.goal_weight)} kg: ${kg(s.toGo)}`,
    `Pace: ${change}${s.pace.label}`,
    waistLine,
  ]
}

function todayLines(r, settings) {
  const stages = r.sleepDeep == null ? '' : ` (deep ${hoursMins(r.sleepDeep)}, REM ${hoursMins(r.sleepRem)}, light ${hoursMins(r.sleepLight)}${r.sleepAwake == null ? '' : `, awake ${whole(r.sleepAwake)} min`})`
  return [
    `Calories: ${show(r.kcal)} (target ${whole(r.kcalTarget)})`,
    `Protein: ${show(r.protein, grams)} (target ${whole(Number(settings.protein_target))} g)`,
    `Carbs: ${show(r.carbs, grams)}`,
    `Fat: ${show(r.fat, grams)}`,
    `Water: ${show(r.water, litres)} (target ${litres(Number(settings.water_target_ml))})`,
    `Sleep last night: score ${show(r.sleep)}, time asleep ${show(r.sleepHours, hoursMins)}${stages}`,
    `Overnight HRV: ${show(r.hrv, (v) => `${whole(v)} ms`)}`,
    `Resting heart rate: ${show(r.rhr)}`,
    `Body Battery on waking: ${show(r.battery)}`,
    `Stress so far: ${show(r.stress)}`,
    `Steps so far: ${show(r.steps)} (goal ${whole(r.stepGoal)})`,
    `Calories burned so far: ${show(r.burned)}${r.burnedActive == null ? '' : ` (${whole(r.burnedActive)} active)`}`,
    `Active minutes so far: ${show(r.intensity)}${r.intensity == null ? '' : ` (${whole(r.moderate ?? 0)} moderate, ${whole(r.vigorous ?? 0)} vigorous counted double)`}`,
    `Marked as the morning after a night out: ${r.nightOut ? 'yes' : 'no'}`,
  ]
}

function weekLines(days, settings, monday, today) {
  const sunday = addDays(monday, 6)
  const end = sunday < today ? sunday : today
  const rows = dayRows(days, settings, datesFrom(monday, end), today)
  const food = foodSummary(rows, days.find((d) => d.kcal != null)?.date)
  const avg = (key, skipToday, format) => show(averageOf(rows, key, skipToday), format)
  return [
    `Calories ${show(food.kcal)}, protein ${show(food.protein, grams)}, carbs ${avg('carbs', true, grams)}, fat ${avg('fat', true, grams)}, water ${show(food.water, litres)} (finished days only${food.missing ? `, ${food.missing} not logged` : ''})`,
    `7-day average weight on ${day(end)}: ${show(average7(days, end), kg)}`,
    `Sleep score ${avg('sleep')}, time asleep ${avg('sleepHours', false, hoursMins)}, HRV ${avg('hrv')}, resting heart rate ${avg('rhr')}, Body Battery on waking ${avg('battery')}`,
    `Steps ${avg('steps', true)} (goal hit ${rows.filter((r) => r.stepsHit).length} days), stress ${avg('stress', true)}, calories burned ${avg('burned', true)}`,
  ]
}

function dayTable(days, settings, today) {
  const rows = dayRows(days, settings, datesFrom(addDays(today, -13), today), today)
  const cell = (v, format = whole) => (v == null ? '-' : format(v))
  return [
    'Day | Weight kg | Calories | Protein g | Carbs g | Fat g | Water L | Steps | Sleep score | Asleep | HRV | Resting HR | Battery on waking | Stress | Calories burned | Night out',
    ...rows.map((r) => [
      `${day(r.date)}${r.isToday ? ' (so far)' : ''}`, cell(r.weight, (v) => v.toFixed(1)), cell(r.kcal), cell(r.protein), cell(r.carbs), cell(r.fat), cell(r.water, (v) => (v / 1000).toFixed(1)),
      cell(r.steps), cell(r.sleep), cell(r.sleepHours, hoursMins), cell(r.hrv), cell(r.rhr), cell(r.battery), cell(r.stress), cell(r.burned), r.nightOut ? 'yes' : '-',
    ].join(' | ')),
  ]
}

function workoutLines(workouts) {
  if (!workouts.length) return ['None recorded']
  return workouts.map((w) => {
    const bits = [w.duration_s != null && `${Math.round(w.duration_s / 60)} min`, w.avg_hr != null && `average heart rate ${whole(w.avg_hr)}`, w.calories != null && `${whole(w.calories)} calories`]
    return `${day(w.date)}: ${w.name || readableKey(w.type ?? 'workout')}, ${bits.filter(Boolean).join(', ')}`
  })
}

function liftLines(exercises, lifts) {
  const lines = []
  for (const g of liftGroups(exercises, lifts)) {
    lines.push(`${g.name}, ${g.date ? `last done ${day(g.date)}` : 'not logged yet'}`)
    for (const { exercise, now, vsLast, next } of g.rows) {
      if (!now) { lines.push(`- ${exercise.name}: not logged yet`); continue }
      const when = now.date === g.date ? '' : ` on ${day(now.date)}`
      lines.push(`- ${exercise.name}: ${now.kg == null ? 'bodyweight' : `${kgText(now.kg)} kg`} for ${liftText(now)}${when}. Against last time: ${vsLast.label}. Next time: ${next}`)
    }
  }
  const unlinked = unlinkedKeys(exercises, lifts)
  if (unlinked.length) lines.push(`Not matched to an exercise in the app yet: ${unlinked.map(readableKey).join(', ')}`)
  return lines
}

// The Health page as plain text, for Claude to read. Uses the page's own sums,
// so both always say the same. UK dates, because it runs on a server elsewhere.
export function healthReport({ settings, sync, days, exercises, lifts, workouts, to_approve: toApprove = [] }, now = new Date()) {
  if (!settings) return "The Health page isn't set up yet."
  const today = ukDate.format(now)
  const monday = mondayOf(today)
  const updated = (time) => (time ? ukFormat.format(new Date(time)) : 'never')
  const part = (title, lines) => `${title}\n${lines.join('\n')}`
  return [
    part(`Health numbers for ${day(today)}, read ${ukFormat.format(now)} UK time`, [
      `Garmin last updated: ${updated(sync?.garmin_ok_at)}`,
      `MyFitnessPal last updated: ${updated(sync?.mfp_ok_at)}`,
      ...(sync?.garmin_error ? [`Garmin problem: ${sync.garmin_error}`] : []),
      ...(sync?.mfp_error ? [`MyFitnessPal problem: ${sync.mfp_error}`] : []),
    ]),
    part('WEIGHT', weightLines(days, settings, today)),
    part('TODAY', todayLines(dayRows(days, settings, [today], today)[0], settings)),
    part(`THIS WEEK, averages from ${day(monday)}`, weekLines(days, settings, monday, today)),
    part(`LAST WEEK, averages from ${day(addDays(monday, -7))}`, weekLines(days, settings, addDays(monday, -7), today)),
    part('LAST 14 DAYS', dayTable(days, settings, today)),
    part('WORKOUTS, last 7 days', workoutLines(workouts)),
    part('LIFTS', [
      ...(toApprove.length ? [`Gym sessions waiting to be checked and approved in the app, so not counted below yet: ${toApprove.map((w) => `${w.name || 'Gym'} on ${day(w.date)}`).join(', ')}`] : []),
      ...liftLines(exercises, lifts),
    ]),
  ].join('\n\n')
}
