import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { LIVE_PICK_TIME, isDone, pairKey, ukDay } from '../lib/horses'

// The price snapshots run every half hour, so the page reloads every 5 minutes and when you come back to it.
const REFRESH_MS = 5 * 60 * 1000
const PAGE = 1000

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

// Every row of a query, a page at a time (Supabase sends at most 1,000). make() builds the query afresh.
async function readAll(make) {
  const out = []
  for (let from = 0; ; from += PAGE) {
    const page = await read(make().range(from, from + PAGE - 1))
    out.push(...page)
    if (page.length < PAGE) return out
  }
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

// Every pick (horse_bets, one row per horse per pick time), with its race's details, oldest first.
// Only loads while `enabled`.
// The live picks are 09:30 only. The 11:00 test picks of 14 Dec stay in horse_bets but aren't counted here.
export function useHorseBets(enabled) {
  const [state, setState] = useState({ rows: null, error: null })
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const rows = await readAll(() =>
        supabase
          .from('horse_bets')
          .select('*, race:horse_races(distance, race_name, sl_name, bf_result_at, result_note)')
          .eq('pick_time', LIVE_PICK_TIME)
          .order('off_at')
          .order('race_id')
          .order('selection_id'),
      )
      setState({ rows, error: null })
    } catch (err) {
      setState((s) => ({ rows: s.rows, error: err.message }))
    }
  }, [enabled])
  useReload(load)
  // bets is null until they've loaded
  return { bets: enabled ? state.rows : null, error: enabled ? state.error : null }
}

// For each picked horse: its card line (horse_runners), Betfair's result from the day (horse_results) and its
// prices at every snapshot (horse_prices), keyed 'race_id|selection_id'. A pick settled before yesterday won't
// change, so it's read once; the rest are read again on each reload. Best effort: the bets show without them.
export function useHorseExtras(bets, enabled) {
  const store = useRef(new Map())
  const [state, setState] = useState({ extras: new Map(), error: null })
  const load = useCallback(async () => {
    if (!enabled || !bets?.length) return
    const yesterday = ukDay(Date.now() - 24 * 60 * 60 * 1000)
    const want = new Map() // race_id -> Set(selection_id)
    const final = new Map() // key -> every bet on it settled before yesterday
    for (const b of bets) {
      const key = pairKey(b)
      final.set(key, (final.get(key) ?? true) && isDone(b) && b.day < yesterday)
      if (store.current.get(key)?.final) continue
      want.set(b.race_id, (want.get(b.race_id) ?? new Set()).add(b.selection_id))
    }
    if (!want.size) return
    try {
      const races = [...want.keys()]
      const got = new Map()
      const slot = (r) => {
        const key = pairKey(r)
        if (!want.get(r.race_id)?.has(r.selection_id)) return null
        if (!got.has(key)) got.set(key, { runner: null, result: null, prices: [] })
        return got.get(key)
      }
      for (let i = 0; i < races.length; i += 40) {
        const ids = races.slice(i, i + 40)
        const sels = [...new Set(ids.flatMap((r) => [...want.get(r)]))]
        const [runners, results, prices] = await Promise.all([
          readAll(() => supabase.from('horse_runners').select('race_id, selection_id, cloth, jockey, trainer')
            .in('race_id', ids).in('selection_id', sels).order('race_id').order('selection_id')),
          readAll(() => supabase.from('horse_results').select('race_id, selection_id, nonrunner, bf_won, bf_placed, pos, pos_text, sp, sp_frac, bsp')
            .in('race_id', ids).in('selection_id', sels).order('race_id').order('selection_id')),
          readAll(() => supabase.from('horse_prices').select('race_id, selection_id, label, taken_at, b365_win, b365_frac, nonrunner')
            .in('race_id', ids).in('selection_id', sels).order('race_id').order('selection_id').order('label')),
        ])
        for (const r of runners) { const s = slot(r); if (s) s.runner = r }
        for (const r of results) { const s = slot(r); if (s) s.result = r }
        for (const r of prices) { const s = slot(r); if (s) s.prices.push(r) }
      }
      for (const [race, sels] of want) {
        for (const sel of sels) {
          const key = `${race}|${sel}`
          store.current.set(key, { ...(got.get(key) ?? { runner: null, result: null, prices: [] }), final: final.get(key) })
        }
      }
      setState({ extras: new Map(store.current), error: null })
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    }
  }, [bets, enabled])
  useReload(load)
  return state
}

// Each pick time's run (horse_pick_runs), newest first: so a day with no picks reads differently from a run that
// didn't happen.
export function useHorsePickRuns(enabled) {
  const [state, setState] = useState({ rows: null, error: null })
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const rows = await read(
        supabase.from('horse_pick_runs').select('*').eq('pick_time', LIVE_PICK_TIME).order('day', { ascending: false }).limit(120),
      )
      setState({ rows, error: null })
    } catch (err) {
      setState((s) => ({ rows: s.rows, error: err.message }))
    }
  }, [enabled])
  useReload(load)
  return { runs: enabled ? state.rows : null, error: enabled ? state.error : null }
}

// The newest price snapshot that worked, and whether the one after it failed: for the "prices checked" line.
export function useHorseSnapshot() {
  const [state, setState] = useState({ last: null, failed: false })
  const load = useCallback(async () => {
    try {
      const rows = await read(
        supabase.from('horse_snapshots').select('taken_at, day, ok').or('slot.is.null,slot.neq.check').order('taken_at', { ascending: false }).limit(6),
      )
      const last = rows.find((r) => r.ok) ?? null
      setState({ last, failed: Boolean(rows[0] && !rows[0].ok) })
    } catch {
      // just a status line: leave it as it was
    }
  }, [])
  useReload(load)
  return state
}

// The replay (horses/replay.py): every snapshot of each day scored as the 09:30 picks are, its picks settled, and
// each day's check that its 09:30 replay made the live 09:30 picks. rows carry pick_time = label, for byOff.
export function useHorseReplay(enabled) {
  const [state, setState] = useState({ days: null, rows: null, runs: null, error: null })
  const load = useCallback(async () => {
    if (!enabled) return
    try {
      const [days, rows, runs] = await Promise.all([
        read(supabase.from('horse_replay_days').select('day, check_passed, inputs, snapshots, picks, note').order('day')),
        readAll(() =>
          supabase
            .from('horse_replay')
            .select('day, label, race_id, selection_id, horse, course, off_at, stake, ev, confidence, b365_price, b365_frac, result, pos_text, field_at_off, settled_at, pl_bog, pl_sp, pl_bsp_win')
            .order('day')
            .order('label')
            .order('race_id')
            .order('selection_id'),
        ),
        readAll(() =>
          supabase.from('horse_replay_runs').select('day, label, races, races_off, races_scored, runners_scored, picks, skipped').order('day').order('label'),
        ),
      ])
      setState({ days, rows: rows.map((r) => ({ ...r, pick_time: r.label })), runs, error: null })
    } catch (err) {
      setState((s) => ({ ...s, error: err.message }))
    }
  }, [enabled])
  useReload(load)
  return state
}
