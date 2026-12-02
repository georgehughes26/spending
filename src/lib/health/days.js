import { isWeekend } from './dates'

const num = (v) => (v == null ? null : Number(v))

// Over by a little isn't a miss: the old page allowed 100 kcal too.
export const KCAL_LEEWAY = 100

export function dayRows(days, settings, dates, today) {
  const byDate = new Map(days.map((d) => [d.date, d]))
  return dates.map((date) => {
    const d = byDate.get(date) ?? {}
    const kcal = num(d.kcal)
    const kcalTarget = num(d.kcal_target) ?? Number(settings.kcal_target)
    const protein = num(d.protein_g)
    const water = num(d.water_ml) || null
    const done = date < today
    return {
      date,
      weekend: isWeekend(date),
      isToday: date === today,
      future: date > today,
      kcal,
      kcalTarget,
      kcalMissed: kcal != null && kcal > kcalTarget + KCAL_LEEWAY,
      protein,
      // Today isn't a miss until it's over.
      proteinMissed: done && protein != null && protein < Number(settings.protein_target),
      water,
      waterMissed: done && water != null && water < Number(settings.water_target_ml),
      weight: num(d.weight_kg),
      sleep: num(d.sleep_score),
      sleepHours: num(d.sleep_hours),
      rhr: num(d.rhr),
      hrv: num(d.hrv_ms),
      steps: num(d.steps),
      nightOut: Boolean(d.night_out),
    }
  })
}

// Averages over finished days that were logged, so a half-eaten today never
// drags them down. Days before food logging began (`firstLogged`) don't count
// as missed.
export function foodSummary(rows, firstLogged) {
  const done = rows.filter((r) => !r.isToday && !r.future)
  const avg = (list, key) => (list.length ? Math.round(list.reduce((t, r) => t + r[key], 0) / list.length) : null)
  const fed = done.filter((r) => r.kcal != null)
  return {
    kcal: avg(fed, 'kcal'),
    kcalTarget: avg(fed, 'kcalTarget'),
    protein: avg(done.filter((r) => r.protein != null), 'protein'),
    water: avg(done.filter((r) => r.water != null), 'water'),
    missing: firstLogged ? done.filter((r) => r.date >= firstLogged && r.kcal == null).length : 0,
  }
}
