// The bet365 log: every UK and Irish greyhound runner's bet365 price from each quarter-hour MoviOdds board,
// kept for testing price-based betting rules later. A runner gets a row only when something about it changed
// since the last row saved for it (price, price time, scratched, suspended, favourite, race status, start
// time...). Once a race has resulted, each runner also gets a result row: its placing, its last price on the
// board, and bet365's SP when its placing has one (usually 1st and 2nd only; never a stand-in). Rows go to gh_bet365_ticks during the day; the
// job writes each finished day to Storage as greyhounds/bet365/YYYY-MM-DD.csv.gz and then removes them.
// No imports, so it can be tested away from Supabase (supabase/functions/greyhounds-betfair/bet365_log.test.ts).

// As moviodds.py: 'Trap 3 (Swift Dog)' or 'Swift Dog' -> 'swiftdog'
export const norm = (name: string) => (name ?? '').trim().replace(/^trap\s*\d+\s*\(|\)$/gi, '').toLowerCase().replace(/[^a-z0-9]/g, '')
export const utcMs = (t: string) => Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(t) ? t : t + 'Z')

const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const text = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))
const dogName = (name: unknown) => String(name ?? '').replace(/^Trap \d+ \((.*)\)$/, '$1').trim()
const RESULTED = new Set(['result_interim', 'result_final'])

export type Tick = {
  day: string // UK date of the board
  check_at: string // when this check ran
  kind: 'price' | 'result'
  mv_race_id: string // MoviOdds' race id
  trap: number
  dog: string
  race_id: string | null // ours (gh_races), when matched
  course: string | null
  jump_at: string | null // advertised start
  race_no: number | null
  race_status: string | null // open / off / suspended / result_interim / result_final ...
  win_frac: string | null // price rows: bet365's price now; result rows: its last price on the board
  win_odds: number | null
  price_ts: string | null // when MoviOdds last saw the price change, as it gives it
  scratched: boolean
  suspended: boolean
  fav: boolean // bet365's favourite
  pos: number | null // result rows: finishing position; empty when unplaced
  sp_frac: string | null // result rows: bet365's SP from its placing; empty when there's none (unplaced, or a 3rd without one)
  sp_odds: number | null
}

// A runner's identity, as the table's key has it: the same trap with a different dog (a reserve) is its own
// runner. The name is as saved, not normalised, so it always finds the row the table holds for it.
export const tickKey = (t: Pick<Tick, 'mv_race_id' | 'kind' | 'trap' | 'dog'>) => [t.mv_race_id, t.kind, t.trap, t.dog ?? ''].join('|')

// Everything that counts as a change: all but the check time and our race id. Values are compared as the
// database gives them back (numbers as numbers, times as instants, empty text as null).
export function sig(t: Partial<Tick>) {
  const s = (v: unknown) => text(v) ?? ''
  const n = (v: unknown) => String(num(v) ?? '')
  const at = (v: unknown) => (text(v) ? String(utcMs(String(v))) : '')
  const b = (v: unknown) => (v === true ? '1' : '0')
  return [s(t.dog), s(t.course), at(t.jump_at), n(t.race_no), s(t.race_status), s(t.win_frac), n(t.win_odds), s(t.price_ts),
    b(t.scratched), b(t.suspended), b(t.fav), n(t.pos), s(t.sp_frac), n(t.sp_odds)].join('|')
}

// Today's UK and Irish races on the board.
export function todaysRaces(board: any, day: string) {
  const ymd = day.replaceAll('-', '')
  return (board?.races ?? []).filter((x: any) => x.region === '101' && (x.date ?? '') === ymd && text(x.race_id))
}

// Which of our races each board race is: one starting within `matchMs` with one of our dogs in its trap, among
// its runners or placings (as the results matching does). A board race that could be two of ours, or one of
// ours that two board races claim, is left unmatched. `ours`: { race_id, race_dt, dogs: Set('trap|name') }.
export function matchRaces(races: any[], ours: any[], matchMs: number) {
  const out = new Map<string, string>()
  const claims = new Map<string, string[]>()
  for (const race of races) {
    if (!race.jump_utc) continue
    const t = utcMs(race.jump_utc)
    const near = ours.filter((o: any) => Math.abs(utcMs(o.race_dt) - t) <= matchMs)
    if (!near.length) continue
    const dogs = new Set([...(race.runners ?? []), ...(race.result?.placings ?? [])]
      .filter((x: any) => num(x.number) !== null && norm(x.name))
      .map((x: any) => `${Number(x.number)}|${norm(x.name)}`))
    const hit = near.filter((o: any) => [...o.dogs].some((d) => dogs.has(d)))
    if (hit.length !== 1) continue
    const id = String(race.race_id)
    out.set(id, hit[0].race_id)
    claims.set(hit[0].race_id, [...(claims.get(hit[0].race_id) ?? []), id])
  }
  for (const ids of claims.values()) if (ids.length > 1) for (const id of ids) out.delete(id)
  return out
}

// Every row this check could save: one per runner, and once a race has resulted, one result row per runner
// (every placing, and every runner that wasn't placed). The SP is only ever bet365's own, from a placing.
export function boardTicks(races: any[], ids: Map<string, string>, day: string, checkAt: string): Tick[] {
  const out: Tick[] = []
  const seen = new Set<string>()
  const add = (t: Tick) => {
    const k = tickKey(t)
    if (!seen.has(k)) {
      seen.add(k)
      out.push(t)
    }
  }
  for (const race of races) {
    const mv = String(race.race_id)
    const base = {
      day, check_at: checkAt, mv_race_id: mv, race_id: ids.get(mv) ?? null, course: text(race.course),
      jump_at: text(race.jump_utc), race_no: num(race.number), race_status: text(race.status),
    }
    const runners = (race.runners ?? []).filter((x: any) => num(x.number) !== null)
    for (const x of runners) {
      add({
        ...base, kind: 'price', trap: Number(x.number), dog: dogName(x.name),
        win_frac: text(x.win_frac), win_odds: num(x.win_odds), price_ts: text(x.price_ts),
        scratched: x.scratched === true, suspended: x.suspended === true, fav: x.favourite === true,
        pos: null, sp_frac: null, sp_odds: null,
      })
    }
    const placings = (race.result?.placings ?? []).filter((p: any) => num(p.number) !== null)
    if (!RESULTED.has(race.status) || !placings.length) continue
    const placed = new Map<number, any>()
    for (const p of placings) if (!placed.has(Number(p.number))) placed.set(Number(p.number), p)
    const runnerIn = (trap: number) => {
      const all = runners.filter((x: any) => Number(x.number) === trap)
      return all.find((x: any) => !x.scratched) ?? all[0]
    }
    const traps = [...new Set([...placed.keys(), ...runners.map((x: any) => Number(x.number))])].sort((a, b) => a - b)
    for (const trap of traps) {
      const p = placed.get(trap)
      const r = p ? runnerIn(trap) : null
      for (const x of p ? [r] : runners.filter((y: any) => Number(y.number) === trap)) {
        const final = x && !x.scratched ? { frac: text(x.win_frac), odds: num(x.win_odds) } : { frac: null, odds: null }
        add({
          ...base, kind: 'result', trap, dog: dogName(p?.name || x?.name),
          win_frac: final.frac, win_odds: final.odds, price_ts: text(x?.price_ts),
          scratched: x?.scratched === true, suspended: x?.suspended === true, fav: p?.favourite === true || x?.favourite === true,
          pos: p ? num(p.position) : null,
          sp_frac: p ? text(p.sp_frac) : null,
          sp_odds: p ? num(p.sp_odds) : null,
        })
      }
    }
  }
  return out
}

// The rows that differ from the last one saved for the same runner (or that are new).
export function changedTicks(ticks: Tick[], last: Partial<Tick>[]) {
  const held = new Map(last.map((t) => [tickKey(t as Tick), sig(t)]))
  return ticks.filter((t) => held.get(tickKey(t)) !== sig(t))
}

// One check's log, for the Edge Function's log line: counts only.
export function logBoard(board: any, ours: any[], last: Partial<Tick>[], day: string, checkAt: string, matchMs: number) {
  const races = todaysRaces(board, day)
  const ticks = boardTicks(races, matchRaces(races, ours, matchMs), day, checkAt)
  const rows = changedTicks(ticks, last)
  const price = rows.filter((t) => t.kind === 'price')
  return {
    rows,
    races: races.length,
    priced: ticks.filter((t) => t.kind === 'price' && !t.scratched && (t.win_odds ?? 0) > 1).length,
    changes: price.length,
    results: new Set(rows.filter((t) => t.kind === 'result').map((t) => t.mv_race_id)).size,
  }
}
