import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { LIVE_START, ukClock, ukDay } from '../lib/greyhounds'

// The job updates the tables every half hour, so the page reloads every 5
// minutes and when you come back to it.
const REFRESH_MS = 5 * 60 * 1000

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

function useReload(load) {
  useEffect(() => {
    load()
    const timer = setInterval(load, REFRESH_MS)
    const onVisible = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])
}

// The model's details and the job's last run (gh_model), for the Greyhounds page.
export function useGreyhoundModel() {
  const [state, setState] = useState({ model: null, loading: true, error: null })
  const load = useCallback(async () => {
    try {
      const info = await read(supabase.from('gh_model').select('info').eq('id', 1).maybeSingle())
      setState({ model: info?.info ?? null, loading: false, error: null })
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message }))
    }
  }, [])
  useReload(load)
  return state
}

// One day's races for the picks list. Days already loaded are kept, so going
// back to one is instant, and a slow answer can't replace a newer day's.
export function useGreyhoundRaces(kind, day) {
  const [byDay, setByDay] = useState({})
  const load = useCallback(async () => {
    if (!day) return
    const key = `${kind} ${day}`
    try {
      const rows = await read(supabase.from('gh_races').select('*').eq('kind', kind).eq('day', day).order('race_dt'))
      setByDay((s) => ({ ...s, [key]: { rows, error: null } }))
    } catch (err) {
      setByDay((s) => ({ ...s, [key]: { rows: s[key]?.rows ?? null, error: err.message } }))
    }
  }, [kind, day])
  useReload(load)
  const got = day ? byDay[`${kind} ${day}`] : null
  // races is null until the day has loaded
  return { races: got?.rows ?? null, error: got?.error ?? null }
}

// Each live day's totals for every pick at 1 unit (gh_days' units_ columns), oldest first, for the All races
// view's totals. One row a day, so one request. Only loads while `enabled`.
export function useGreyhoundPickDays(enabled) {
  const [state, setState] = useState({ rows: null, error: null })
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const rows = await read(
        // every column, so the page still loads before the units_void / units_no_b365 columns are added
        // (supabase/migration_greyhounds_results.sql): those counts just read 0 until then
        supabase.from('gh_days').select('*')
          .eq('kind', 'live').eq('test', false).gte('day', LIVE_START).order('day'),
      )
      setState({ rows, error: null })
    } catch (err) {
      setState((s) => ({ rows: s.rows, error: err.message }))
    }
  }, [enabled])
  useReload(load)
  // days is null until they've loaded
  return { days: enabled ? state.rows : null, error: enabled ? state.error : null }
}

const PAGE = 1000

// Every live bet (gh_bets, one row per bet, written by the job), oldest first, for the Bets view.
// Supabase sends at most 1,000 rows at a time, so they come in pages. Only loads while `enabled`.
// The Edge Function saves each bet's first bet365 price in gh_bet365 as soon as it sees it; the job only copies
// it into gh_bets at :10 and :40. So for today's (and last night's) bets still without one, read it live.
// Best effort: if it can't be read, the bets still show and the job fills the price in later.
async function withLiveBet365(bets) {
  const since = ukDay(Date.now() - 24 * 60 * 60 * 1000)
  const missing = bets.filter((b) => b.b365 == null && b.day >= since)
  if (!missing.length) return bets
  const seen = new Map()
  try {
    const ids = [...new Set(missing.map((b) => b.race_id))]
    for (let i = 0; i < ids.length; i += 100) {
      const page = await read(
        supabase.from('gh_bet365').select('race_id,trap,price,frac,seen_at').in('race_id', ids.slice(i, i + 100)),
      )
      for (const r of page) seen.set(`${r.race_id}|${r.trap}`, r)
    }
  } catch {
    return bets
  }
  return bets.map((b) => {
    const r = b.b365 == null ? seen.get(`${b.race_id}|${b.trap}`) : null
    return r ? { ...b, b365: Number(r.price), b365_frac: r.frac ?? '', b365_at: ukClock(r.seen_at) } : b
  })
}

export function useGreyhoundBets(enabled) {
  const [state, setState] = useState({ rows: null, error: null })
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const rows = new Map()
      for (let from = 0; ; from += PAGE) {
        const page = await read(
          supabase.from('gh_bets').select('*').order('race_dt').order('race_id').range(from, from + PAGE - 1),
        )
        for (const r of page) rows.set(r.race_id, r)
        if (page.length < PAGE) break
      }
      setState({ rows: await withLiveBet365([...rows.values()]), error: null })
    } catch (err) {
      setState((s) => ({ rows: s.rows, error: err.message }))
    }
  }, [enabled])
  useReload(load)
  // bets is null until they've loaded
  return { bets: enabled ? state.rows : null, error: enabled ? state.error : null }
}
