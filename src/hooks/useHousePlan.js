import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { HOUSE_DEFAULTS, readHouse } from '../lib/money/house'

// Your saved Road to house numbers, or the starting ones until you save some. If they couldn't be read, `error` says
// so and saving is off, so the starting numbers can't overwrite yours.
export function useHousePlan(userId) {
  const [settings, setSettings] = useState(HOUSE_DEFAULTS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!userId) return
    let current = true
    supabase.from('house_plan').select('settings').eq('user_id', userId).maybeSingle().then(({ data, error: readError }) => {
      if (!current) return
      // PGRST205: the table isn't there yet.
      if (readError) setError(readError.code === 'PGRST205' ? 'Run supabase/migration_house_plan.sql in Supabase to save changes here.' : `Couldn't load your saved numbers, so these are the starting ones: ${readError.message}`)
      else setSettings(readHouse(data?.settings).values)
      setLoading(false)
    })
    return () => {
      current = false
    }
  }, [userId])

  const save = useCallback(async (next) => {
    const { error: saveError } = await supabase
      .from('house_plan')
      .upsert({ user_id: userId, settings: next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (saveError) throw new Error(saveError.message)
    setSettings(next)
  }, [userId])

  return { settings, loading, error, save }
}
