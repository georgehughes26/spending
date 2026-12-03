import { addDays, datesFrom, daysBetween } from './dates.js'

const weighIns = (days) => days.filter((d) => d.weight_kg != null).map((d) => ({ date: d.date, kg: Number(d.weight_kg) }))

// Average of the weigh-ins in the 7 days up to and including `date`.
export function average7(days, date) {
  const from = addDays(date, -6)
  const recent = weighIns(days).filter((w) => w.date >= from && w.date <= date)
  return recent.length ? recent.reduce((t, w) => t + w.kg, 0) / recent.length : null
}

// Kg gained (+) or lost (-) a week: the straight line of best fit through
// the last 4 weeks of weigh-ins. One heavy or light morning barely moves it.
export function weeklyChange(days, date) {
  const points = weighIns(days)
    .filter((w) => w.date > addDays(date, -28) && w.date <= date)
    .map((w) => ({ x: daysBetween(date, w.date), y: w.kg }))
  if (points.length < 5 || points[points.length - 1].x - points[0].x < 10) return null
  const mx = points.reduce((t, p) => t + p.x, 0) / points.length
  const my = points.reduce((t, p) => t + p.y, 0) / points.length
  const top = points.reduce((t, p) => t + (p.x - mx) * (p.y - my), 0)
  return (7 * top) / points.reduce((t, p) => t + (p.x - mx) ** 2, 0)
}

export const inTimeOff = (settings, date) =>
  Boolean(settings.time_off_start && settings.time_off_end && date >= settings.time_off_start && date <= settings.time_off_end)

export function paceStatus(settings, change, date) {
  if (inTimeOff(settings, date)) return { key: 'off', label: 'Time off' }
  if (change == null) return { key: 'unknown', label: 'Not enough weigh-ins yet' }
  const loss = Math.round(-change * 10) / 10
  if (loss < Number(settings.pace_min)) return { key: 'slow', label: 'Slower than plan' }
  if (loss > Number(settings.pace_max)) return { key: 'fast', label: 'Faster than plan' }
  return { key: 'on', label: 'On plan' }
}

// The day you'd get there losing `perWeek`, not counting time off.
export function arrivalDate(settings, kgToGo, perWeek, from) {
  if (kgToGo <= 0) return from
  let left = Math.ceil((kgToGo / perWeek) * 7)
  let date = from
  while (left > 0) {
    if (!inTimeOff(settings, date)) left -= 1
    date = addDays(date, 1)
  }
  return date
}

export function weightSummary(days, settings, today) {
  const all = weighIns(days)
  if (!all.length) return null
  const latest = all[all.length - 1]
  const average = average7(days, latest.date)
  const toGo = average - Number(settings.goal_weight)
  const change = weeklyChange(days, latest.date)
  return {
    latest,
    average,
    lost: Number(settings.start_weight) - average,
    toGo,
    change,
    pace: paceStatus(settings, change, today),
    soonest: arrivalDate(settings, toGo, Number(settings.pace_max), today),
    latestArrival: arrivalDate(settings, toGo, Number(settings.pace_min), today),
  }
}

// One point per day for the chart. `plan` is where losing the planned amount
// would have put you, counting from the first average shown and pausing for
// time off.
export function weightSeries(days, settings, start, end, today) {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const dates = datesFrom(start, end)
  const anchorDate = dates.find((d) => d <= today && average7(days, d) != null)
  const anchor = anchorDate ? average7(days, anchorDate) : null
  let counted = 0
  return dates.map((date) => {
    if (anchor != null && date > anchorDate && !inTimeOff(settings, date)) counted += 1
    const kg = byDate.get(date)?.weight_kg
    const plan = anchor != null && date >= anchorDate
      ? [anchor - (Number(settings.pace_max) * counted) / 7, anchor - (Number(settings.pace_min) * counted) / 7]
      : null
    return {
      date,
      weight: kg != null ? Number(kg) : null,
      average: date <= today ? average7(days, date) : null,
      plan,
      note: byDate.get(date)?.weight_note ?? null,
    }
  })
}
