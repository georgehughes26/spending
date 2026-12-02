import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const REFRESH_MS = 5 * 60 * 1000

const EMPTY = { settings: null, days: [], workouts: [], exercises: [], lifts: [], sync: null }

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

  const refresh = useCallback(async () => {
    if (!userId) return
    const mine = (table) => supabase.from(table).select('*').eq('user_id', userId)
    try {
      const [settings, days, workouts, exercises, lifts, sync] = await Promise.all([
        read(mine('health_settings').maybeSingle()),
        read(mine('health_days').order('date', { ascending: false }).limit(1000)),
        read(mine('health_workouts').order('date', { ascending: false }).order('start_time', { ascending: false }).limit(500)),
        read(mine('health_exercises').order('sort_order')),
        read(mine('health_lifts').order('date', { ascending: false }).limit(1000)),
        read(mine('health_sync').maybeSingle()),
      ])
      setData({ settings, days: days.reverse(), workouts, exercises, lifts, sync })
      setError(null)
    } catch (err) {
      setError(err.message)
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

  return { ...data, loading, error, refresh, addWater, saveDay, saveSettings, saveExercise, addExercise }
}
