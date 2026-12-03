import { isWeekend } from './dates.js'

const num = (v) => (v == null ? null : Number(v))
const hours = (mins) => (mins == null ? null : Number(mins) / 60)

// Over by a little isn't a miss: the old page allowed 100 kcal too.
export const KCAL_LEEWAY = 100

// Garmin's step goal sat at its own 7,500 until the real goal, 10,000, was set
// there, so days still carrying that are judged against 10,000.
const STEP_GOAL = 10000
const GARMIN_OLD_STEP_GOAL = 7500
const stepGoalOf = (d) => {
  const goal = num(d.step_goal)
  return goal && goal !== GARMIN_OLD_STEP_GOAL ? goal : STEP_GOAL
}

export function dayRows(days, settings, dates, today) {
  const byDate = new Map(days.map((d) => [d.date, d]))
  return dates.map((date) => {
    const d = byDate.get(date) ?? {}
    const kcal = num(d.kcal)
    const kcalTarget = num(d.kcal_target) ?? Number(settings.kcal_target)
    const protein = num(d.protein_g)
    const water = num(d.water_ml) || null
    const done = date < today
    const staged = d.sleep_deep_min != null && d.sleep_rem_min != null && d.sleep_light_min != null
    const moderate = num(d.moderate_min)
    const vigorous = num(d.vigorous_min)
    return {
      date,
      weekend: isWeekend(date),
      isToday: date === today,
      future: date > today,
      kcal,
      kcalTarget,
      kcalMissed: kcal != null && kcal > kcalTarget + KCAL_LEEWAY,
      protein,
      carbs: num(d.carbs_g),
      fat: num(d.fat_g),
      // Today isn't a miss until it's over.
      proteinMissed: done && protein != null && protein < Number(settings.protein_target),
      water,
      waterMissed: done && water != null && water < Number(settings.water_target_ml),
      weight: num(d.weight_kg),
      sleep: num(d.sleep_score),
      sleepHours: num(d.sleep_hours),
      rhr: num(d.rhr),
      hrv: num(d.hrv_ms),
      sleepDeep: staged ? hours(d.sleep_deep_min) : null,
      sleepRem: staged ? hours(d.sleep_rem_min) : null,
      sleepLight: staged ? hours(d.sleep_light_min) : null,
      sleepUnsplit: staged ? null : num(d.sleep_hours),
      sleepAwake: num(d.sleep_awake_min),
      battery: num(d.battery_wake),
      batteryHigh: num(d.battery_high),
      batteryLow: num(d.battery_low),
      stress: num(d.stress),
      steps: num(d.steps),
      stepGoal: stepGoalOf(d),
      stepsHit: d.steps != null && Number(d.steps) >= stepGoalOf(d),
      burned: num(d.kcal_burned),
      burnedActive: num(d.kcal_active),
      moderate,
      vigorous,
      // Garmin counts vigorous minutes double.
      intensity: moderate == null && vigorous == null ? null : (moderate ?? 0) + 2 * (vigorous ?? 0),
      nightOut: Boolean(d.night_out),
    }
  })
}

// Average over the days that have a number. A running total (like steps) skips
// today, so a half-finished day never drags it down.
export function averageOf(rows, key, skipToday) {
  const list = rows.filter((r) => r[key] != null && !(skipToday && r.isToday))
  return list.length ? list.reduce((t, r) => t + r[key], 0) / list.length : null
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
