import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

// Payments between two dates (the month's payday dates), the shop rules for
// suggestions, and how many are waiting to be sorted in other months.
export function usePayments(userId, from, to) {
  const [payments, setPayments] = useState([])
  const [rules, setRules] = useState([])
  const [toSortElsewhere, setToSortElsewhere] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const refresh = useCallback(async () => {
    if (!userId || !from || !to) return []
    try {
      const [inRange, ruleRows, waiting] = await Promise.all([
        read(supabase.from('payments').select('*').eq('user_id', userId).gte('date', from).lte('date', to)
          .order('date', { ascending: false }).order('paid_at', { ascending: false })),
        read(supabase.from('payment_rules').select('merchant_key, category').eq('user_id', userId)),
        read(supabase.from('payments').select('date').eq('user_id', userId).eq('status', 'to_sort')),
      ])
      setPayments(inRange)
      setRules(ruleRows)
      setToSortElsewhere(waiting.map((p) => p.date).filter((d) => d < from || d > to))
      setError(null)
      return inRange
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setLoading(false)
    }
  }, [userId, from, to])

  useEffect(() => {
    setLoading(true)
    refresh()
  }, [refresh])

  // Adds new payments, skipping any already in. Says how many were new.
  const importPayments = useCallback(async (rows) => {
    const added = await read(supabase.from('payments')
      .upsert(rows.map((r) => ({ ...r, user_id: userId })), { onConflict: 'user_id,source,source_id', ignoreDuplicates: true })
      .select('id'))
    await refresh()
    return added.length
  }, [userId, refresh])

  // Saves changes ({ id, status, parts, note?, rule? }) and gives back the
  // payments as they are now, so the weeks can be worked out again.
  const applyChanges = useCallback(async (changes) => {
    await Promise.all(changes.map(({ id, status, parts, note }) =>
      read(supabase.from('payments').update({ status, parts, ...(note === undefined ? {} : { note }) }).eq('id', id))))
    const learned = changes.filter((c) => c.rule).map((c) => ({ user_id: userId, ...c.rule }))
    if (learned.length) {
      const latest = [...new Map(learned.map((r) => [r.merchant_key, r])).values()]
      await read(supabase.from('payment_rules').upsert(latest, { onConflict: 'user_id,merchant_key' }))
    }
    const fresh = await refresh()
    if (!fresh) throw new Error("Saved, but couldn't reload your payments. Refresh the page.")
    return fresh
  }, [userId, refresh])

  return { payments, rules, toSortElsewhere, loading, error, importPayments, applyChanges }
}
