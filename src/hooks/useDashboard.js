import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

// Everything else the dashboard needs, beyond months and pots: every week's
// spending, the live bank balances and your categories. A missing optional
// table just means less to show.
export function useDashboard(userId) {
  const [data, setData] = useState({ weeks: [], liveBalances: [], categories: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    if (!userId) return
    const optional = (query) => read(query).catch(() => [])
    try {
      const [weeks, categories, liveBalances] = await Promise.all([
        read(supabase.from('weekly_spending').select('month, week_start, week_end, spending').eq('user_id', userId).order('week_start')),
        read(supabase.from('spending_categories').select('name, sort_order').eq('user_id', userId).order('sort_order')),
        optional(supabase.from('live_balances').select('source, account, name, balance, updated_at').eq('user_id', userId)),
      ])
      setData({ weeks, categories: categories.map((c) => c.name), liveBalances })
      setError(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    load()
  }, [load])

  return { ...data, loading, error }
}
