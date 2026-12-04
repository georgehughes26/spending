import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

// The payments between two dates for the spending history, and the date of
// your very first payment, so it knows how far back the months go.
export function usePaymentHistory(userId, from, to) {
  const [state, setState] = useState({ payments: [], loading: true, error: null })
  const [firstDate, setFirstDate] = useState(null)

  useEffect(() => {
    if (!userId) return
    let alive = true
    supabase.from('payments').select('date').eq('user_id', userId).neq('status', 'deleted')
      .order('date', { ascending: true }).limit(1)
      .then(({ data }) => { if (alive) setFirstDate(data?.[0]?.date ?? null) })
    return () => { alive = false }
  }, [userId])

  useEffect(() => {
    if (!userId || !from || !to) return
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    supabase.from('payments').select('id, source, date, paid_at, merchant, amount, status, parts, note')
      .eq('user_id', userId).neq('status', 'deleted').gte('date', from).lte('date', to)
      .order('date', { ascending: false }).order('paid_at', { ascending: false })
      .then(({ data, error }) => {
        if (alive) setState({ payments: error ? [] : data, loading: false, error: error?.message ?? null })
      })
    return () => { alive = false }
  }, [userId, from, to])

  return { ...state, firstDate }
}
