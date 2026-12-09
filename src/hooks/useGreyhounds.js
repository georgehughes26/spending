import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { BET_RULE, isBet } from '../lib/greyhounds'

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

// Each day's totals (the gh_days view, one row a day) and the model's details.
export function useGreyhoundDays() {
  const [state, setState] = useState({ days: [], model: null, loading: true, error: null })
  const load = useCallback(async () => {
    try {
      const [days, info] = await Promise.all([
        read(supabase.from('gh_days').select('*').order('day', { ascending: false }).limit(1000)),
        read(supabase.from('gh_model').select('info').eq('id', 1).maybeSingle()),
      ])
      setState({ days, model: info?.info ?? null, loading: false, error: null })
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

// What the Bets view needs of each race.
const BET_COLUMNS =
  'race_id,kind,test,race_dt,day,track,grade,distance,status,model_trap,model_pick,win_chance,model_bsp,winner_sp,result_source,model_won,model_pl,model_pl_bsp'
const PAGE = 1000

// Every bet of one kind (BET_RULE in lib/greyhounds), oldest first, for the Bets view. Supabase
// sends at most 1,000 rows at a time, so they come in pages. Only loads while `enabled`, and keeps
// each kind it has loaded, so switching back is instant.
export function useGreyhoundBets(kind, enabled) {
  const [byKind, setByKind] = useState({})
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const rows = new Map()
      for (let from = 0; ; from += PAGE) {
        const page = await read(
          supabase
            .from('gh_races')
            .select(BET_COLUMNS)
            .eq('kind', kind)
            .gte('win_chance', BET_RULE.minChance)
            .order('race_dt')
            .order('race_id')
            .range(from, from + PAGE - 1),
        )
        for (const r of page) rows.set(r.race_id, r)
        if (page.length < PAGE) break
      }
      const bets = [...rows.values()].filter((r) => isBet(r))
      setByKind((s) => ({ ...s, [kind]: { rows: bets, error: null } }))
    } catch (err) {
      setByKind((s) => ({ ...s, [kind]: { rows: s[kind]?.rows ?? null, error: err.message } }))
    }
  }, [kind, enabled])
  useReload(load)
  const got = enabled ? byKind[kind] : null
  // bets is null until they've loaded
  return { bets: got?.rows ?? null, error: got?.error ?? null }
}
