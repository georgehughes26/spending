import { dayMonth, weekday } from './dates.js'

const num = (v) => (v == null ? null : Number(v))
const sum = (list) => list.reduce((t, n) => t + n, 0)
const trim = (n) => String(Math.round(n * 1000) / 1000)
const plural = (n) => `${n} rep${Math.abs(n) === 1 ? '' : 's'}`

// The sets that count are the ones at the heaviest weight. Anything lighter
// is a warm-up or a drop, so it's shown but never added to the reps. (Mixing
// those in is what made the old page say "NaN reps".)
export function workingSets(sets) {
  const list = (sets ?? []).map((s) => ({ kg: num(s.kg), reps: Number(s.reps) })).filter((s) => s.reps > 0)
  const weights = list.map((s) => s.kg).filter((k) => k != null && k > 0)
  const kg = weights.length ? Math.max(...weights) : null
  return {
    kg,
    reps: list.filter((s) => kg == null || s.kg === kg).map((s) => s.reps),
    lighter: kg == null ? [] : list.filter((s) => s.kg !== kg),
  }
}

export function compare(now, before) {
  if (!before || !before.reps?.length) return { label: 'First time', direction: 0 }
  if (now.kg != null && before.kg != null && now.kg !== before.kg) {
    const d = now.kg - before.kg
    return { label: `${d > 0 ? '+' : ''}${trim(d)} kg`, direction: Math.sign(d) }
  }
  const d = sum(now.reps) - sum(before.reps)
  if (d === 0) return { label: 'Same', direction: 0 }
  return { label: `${d > 0 ? '+' : ''}${plural(d)}`, direction: Math.sign(d) }
}

// Go up once every set hits its target reps, otherwise stay. A target of 0
// reps means AMRAP (as many as you can), so there's only a total to beat.
export function nextTime(now, exercise) {
  const { target_sets: sets, target_reps: reps, step_kg: step } = exercise
  if (now.kg == null || reps === 0) return `Beat ${sum(now.reps)} total reps${now.kg == null ? '' : ` at ${trim(now.kg)} kg`}`
  const goal = `${sets}x${reps}`
  const done = now.reps.slice().sort((a, b) => b - a).slice(0, sets)
  if (done.length >= sets && done.every((r) => r >= reps)) {
    return `Hit ${goal}. Go up${step ? ` to ${trim(now.kg + Number(step))} kg` : ' a weight'}`
  }
  if (done.length < sets) return `Stay at ${trim(now.kg)} kg for ${goal}`
  const short = sum(done.map((r) => Math.max(0, reps - r)))
  return `Stay at ${trim(now.kg)} kg, ${plural(short)} off ${goal}`
}

export const liftText = (now) =>
  now.reps.join(', ') + (now.lighter.length ? ` (also ${now.lighter.map((s) => `${s.kg == null ? 'bodyweight' : trim(s.kg)}x${s.reps}`).join(', ')})` : '')

export const kgText = (kg) => (kg == null ? 'Body' : trim(kg))

export const SESSION_ORDER = ['Push', 'Pull', 'Legs', 'Upper']

// Every exercise with its latest result, grouped by session.
export function liftGroups(exercises, lifts) {
  const owner = new Map()
  for (const e of exercises) for (const key of e.garmin_keys ?? []) owner.set(key, e.id)

  const history = new Map(exercises.map((e) => [e.id, []]))
  for (const l of lifts) {
    const list = history.get(l.exercise_id ?? owner.get(l.garmin_key))
    const work = workingSets(l.sets)
    if (list && work.reps.length) list.push({ date: l.date, ...work })
  }

  const rows = exercises.map((e) => {
    const list = history.get(e.id).sort((a, b) => a.date.localeCompare(b.date))
    const now = list[list.length - 1]
    if (!now) return { exercise: e, now: null }
    const base = (kg, reps) => (reps?.length ? { kg: num(kg), reps } : null)
    const before = list[list.length - 2] ?? base(e.prev_kg, e.prev_reps)
    const first = base(e.first_kg, e.first_reps) ?? (list.length > 1 ? list[0] : null)
    return { exercise: e, now, vsLast: compare(now, before), vsFirst: compare(now, first), next: nextTime(now, e) }
  })

  const groups = new Map()
  for (const row of rows) {
    const name = row.exercise.session
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(row)
  }
  const rank = (name) => (SESSION_ORDER.includes(name) ? SESSION_ORDER.indexOf(name) : 99)
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([name, list]) => ({
      name,
      date: list.map((r) => r.now?.date).filter(Boolean).sort().pop() ?? null,
      rows: list.sort((a, b) => a.exercise.sort_order - b.exercise.sort_order),
    }))
}

// Watch exercises not linked to one of yours yet.
export function unlinkedKeys(exercises, lifts) {
  const known = new Set(exercises.flatMap((e) => e.garmin_keys ?? []))
  return [...new Set(lifts.filter((l) => l.garmin_key && !l.exercise_id && !known.has(l.garmin_key)).map((l) => l.garmin_key))]
}

export const readableKey = (key) => key.replace(/^_/, '').replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())

// Gym sessions from the watch wait for you to check and approve them. Until
// then their lifts aren't counted anywhere. Sessions from before approving
// existed are already approved.
const isGym = (w) => w.type === 'strength_training'
const byActivity = (lifts) => {
  const map = new Map()
  for (const l of lifts) if (l.activity_id != null) map.set(String(l.activity_id), [...(map.get(String(l.activity_id)) ?? []), l])
  return map
}

// The lifts that count: everything except sessions still waiting.
export function countedLifts(workouts, lifts) {
  const waiting = new Set(workouts.filter((w) => isGym(w) && !w.approved_at).map((w) => String(w.activity_id)))
  return lifts.filter((l) => l.activity_id == null || !waiting.has(String(l.activity_id)))
}

// Gym sessions with lifts in: those waiting for approval, oldest first, and
// the latest few approved ones, newest first, to fix later if needed.
export function gymSessions(workouts, lifts, recent = 5) {
  const sets = byActivity(lifts)
  const withLifts = workouts.filter((w) => isGym(w) && sets.has(String(w.activity_id)))
    .map((w) => ({ workout: w, lifts: sets.get(String(w.activity_id)) }))
    .sort((a, b) => `${b.workout.date} ${b.workout.start_time ?? ''}`.localeCompare(`${a.workout.date} ${a.workout.start_time ?? ''}`))
  return {
    waiting: withLifts.filter((s) => !s.workout.approved_at).reverse(),
    recent: withLifts.filter((s) => s.workout.approved_at).slice(0, recent),
  }
}

// Which of your exercises each watch name belongs to.
const ownerOf = (exercises) => {
  const owner = new Map()
  for (const e of exercises) for (const key of e.garmin_keys ?? []) owner.set(key, e.id)
  return owner
}

const blank = (v) => (v == null ? '' : String(v))

// A session ready to edit: one block per exercise, in your routine's order,
// with its sets as text so the boxes can be typed in.
export function sessionBlocks(exercises, lifts) {
  const owner = ownerOf(exercises)
  const order = new Map(exercises.map((e) => [e.id, e.sort_order ?? 0]))
  return lifts
    .map((l, i) => {
      const exerciseId = l.exercise_id ?? owner.get(l.garmin_key) ?? ''
      return {
        key: `${l.garmin_key ?? 'added'}-${i}`,
        exerciseId,
        watchName: l.garmin_key ?? null,
        sets: (l.sets ?? []).map((s) => ({ kg: blank(s.kg), reps: blank(s.reps) })),
      }
    })
    .sort((a, b) => (order.get(a.exerciseId) ?? 9999) - (order.get(b.exerciseId) ?? 9999))
}

// The "Not listed? Type it in" choice: an exercise you don't have yet.
export const NEW_EXERCISE = 'new'

// Which session group a typed-in exercise joins: the one most of the
// session's other exercises are in, else the session's own name if you
// use it, else Other.
function groupFor(blocks, exercises, sessionName) {
  const tally = new Map()
  for (const b of blocks) {
    const session = exercises.find((e) => e.id === b.exerciseId)?.session
    if (session) tally.set(session, (tally.get(session) ?? 0) + 1)
  }
  const [top] = [...tally].sort((a, b) => b[1] - a[1])
  if (top) return top[0]
  return exercises.some((e) => e.session === sessionName) ? sessionName : 'Other'
}

// Checks an edited session and turns it into what's saved: one row per
// exercise (two blocks of the same exercise are joined), any watch names
// you've matched to an exercise for the first time, so next time they're
// matched for you, and any typed-in exercises to create first (their rows
// carry new_key until they have an id). Gives { error } if something needs
// fixing first.
export function sessionToSave(blocks, exercises, sessionName) {
  const owner = ownerOf(exercises)
  const rows = new Map()
  const learn = new Map()
  const create = new Map()
  const group = groupFor(blocks, exercises, sessionName)
  let order = Math.max(0, ...exercises.filter((e) => e.session === group).map((e) => e.sort_order ?? 0))
  for (const block of blocks) {
    let b = block
    if (b.exerciseId === NEW_EXERCISE) {
      const typed = (b.newName ?? '').trim().replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase())
      if (!typed) return { error: `Type the name of the exercise${b.watchName ? ` your watch called ${readableKey(b.watchName)}` : ''}, or pick one from the list.` }
      // Typed one you already have: it's that one.
      const same = exercises.find((e) => e.name.trim().toLowerCase() === typed.toLowerCase())
      if (same) b = { ...b, exerciseId: same.id }
      else {
        const key = `new:${typed.toLowerCase()}`
        if (!create.has(key)) create.set(key, { key, name: typed, session: group, sort_order: (order += 1), garmin_keys: [] })
        const made = create.get(key)
        if (b.watchName && !owner.has(b.watchName) && !made.garmin_keys.includes(b.watchName)) made.garmin_keys.push(b.watchName)
        b = { ...b, exerciseId: key }
      }
    }
    if (!b.exerciseId) return { error: `Pick which exercise ${b.watchName ? readableKey(b.watchName) : 'the new one'} is, or remove it.` }
    const name = exercises.find((e) => e.id === b.exerciseId)?.name ?? create.get(b.exerciseId)?.name ?? 'an exercise'
    if (!b.sets.length) return { error: `${name} has no sets. Add one, or remove the exercise.` }
    const sets = []
    for (const s of b.sets) {
      const reps = Number(s.reps)
      const kg = String(s.kg).trim() === '' ? null : Number(s.kg)
      if (!Number.isInteger(reps) || reps < 1) return { error: `Every set of ${name} needs a whole number of reps.` }
      if (kg != null && (!Number.isFinite(kg) || kg < 0)) return { error: `Check the weights for ${name}.` }
      sets.push({ kg: kg || null, reps })
    }
    const isNew = create.has(b.exerciseId)
    const row = rows.get(b.exerciseId) ?? (isNew
      ? { exercise_id: null, new_key: b.exerciseId, garmin_key: b.watchName, sets: [] }
      : { exercise_id: b.exerciseId, garmin_key: b.watchName, sets: [] })
    row.sets.push(...sets)
    rows.set(b.exerciseId, row)
    if (!isNew && b.watchName && !owner.has(b.watchName)) {
      const exercise = exercises.find((e) => e.id === b.exerciseId)
      const keys = learn.get(exercise.id) ?? [...(exercise.garmin_keys ?? [])]
      if (!keys.includes(b.watchName)) keys.push(b.watchName)
      learn.set(exercise.id, keys)
    }
  }
  return { lifts: [...rows.values()], learn: [...learn].map(([id, keys]) => ({ id, keys })), create: [...create.values()] }
}

// "Legs · Fri 4 Dec, 18:05"
export const sessionTitle = (w) => `${w.name || 'Gym session'} · ${weekday(w.date)} ${dayMonth(w.date)}${w.start_time ? `, ${w.start_time}` : ''}`
