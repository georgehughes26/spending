import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { RUN_PLAN } from '../lib/health/running'

const REFRESH_MS = 5 * 60 * 1000

const EMPTY = { settings: null, days: [], exercises: [], lifts: [], workouts: [], runs: [], topHr: null, sync: null }

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

// Everything on the Health tab. Reloads by itself every 5 minutes and
// whenever you come back to the page, so new Garmin or MFP numbers appear
// without doing anything.
export function useHealth(userId) {
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const lastLoaded = useRef(null)

  // Says whether anything was different this time (null if it couldn't load).
  const refresh = useCallback(async () => {
    if (!userId) return null
    const mine = (table) => supabase.from(table).select('*').eq('user_id', userId)
    try {
      const [settings, days, exercises, lifts, workouts, runs, top, sync] = await Promise.all([
        read(mine('health_settings').maybeSingle()),
        read(mine('health_days').order('date', { ascending: false }).limit(1000)),
        read(mine('health_exercises').order('sort_order')),
        read(mine('health_lifts').order('date', { ascending: false }).limit(1000)),
        // Gym sessions, to know which are still waiting for you to approve.
        read(supabase.from('health_workouts').select('activity_id, date, start_time, name, type, approved_at')
          .eq('user_id', userId).eq('type', 'strength_training').order('date', { ascending: false }).limit(300)),
        // Runs since the running plan began, for the Running card.
        read(supabase.from('health_workouts').select('activity_id, date, start_time, type, duration_s, distance_m, avg_hr')
          .eq('user_id', userId).ilike('type', '%run%').gte('date', RUN_PLAN.baseline.from).order('date').limit(500)),
        // The highest heart rate the watch has recorded (football, most likely), for the zones.
        read(supabase.from('health_workouts').select('max_hr').eq('user_id', userId).not('max_hr', 'is', null)
          .order('max_hr', { ascending: false }).limit(1)),
        read(mine('health_sync').maybeSingle()),
      ])
      const topHr = top[0]?.max_hr ?? null
      setData({ settings, days: days.reverse(), exercises, lifts, workouts, runs, topHr, sync })
      setError(null)
      const loaded = JSON.stringify([settings, days, exercises, lifts, workouts, runs, topHr, sync])
      const changed = loaded !== lastLoaded.current
      lastLoaded.current = loaded
      return changed
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    const onVisible = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  const run = useCallback(async (query) => {
    await read(query)
    await refresh()
  }, [refresh])

  const addWater = useCallback(
    (date, ml) => run(supabase.rpc('health_add_water', { p_user: userId, p_date: date, p_ml: ml })),
    [run, userId],
  )
  const saveDay = useCallback(
    (date, fields) => run(supabase.from('health_days').upsert({ user_id: userId, date, ...fields }, { onConflict: 'user_id,date' })),
    [run, userId],
  )
  const saveSettings = useCallback(
    (fields) => run(supabase.from('health_settings').upsert({ user_id: userId, ...fields }, { onConflict: 'user_id' })),
    [run, userId],
  )
  const saveExercise = useCallback(
    (id, fields) => run(supabase.from('health_exercises').update(fields).eq('id', id)),
    [run],
  )
  const addExercise = useCallback(
    (fields) => run(supabase.from('health_exercises').insert({ user_id: userId, ...fields })),
    [run, userId],
  )

  // Saves a checked gym session and approves it, all at once. Exercises you
  // typed in are made first (or found, if a try before this one made them).
  // Then links any watch names you matched for the first time, so they're
  // matched next time.
  const saveSession = useCallback(async (activityId, lifts, learn = [], create = []) => {
    const made = new Map()
    for (const e of create) {
      const found = await read(supabase.from('health_exercises').select('id').eq('user_id', userId).eq('name', e.name).maybeSingle())
      const row = found ?? await read(supabase.from('health_exercises')
        .insert({ user_id: userId, name: e.name, session: e.session, sort_order: e.sort_order, garmin_keys: e.garmin_keys })
        .select('id').single())
      made.set(e.key, row.id)
    }
    const rows = lifts.map(({ new_key: key, ...l }) => (key ? { ...l, exercise_id: made.get(key) } : l))
    await read(supabase.rpc('health_save_session', { p_activity: activityId, p_lifts: rows }))
    for (const { id, keys } of learn) await read(supabase.from('health_exercises').update({ garmin_keys: keys }).eq('id', id))
    await refresh()
  }, [refresh, userId])

  return { ...data, loading, error, refresh, addWater, saveDay, saveSettings, saveExercise, addExercise, saveSession }
}
