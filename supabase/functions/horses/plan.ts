// The horses price log's own logic: when a snapshot is due, which bet365 race and runner each of ours is, and
// the rows a snapshot saves. No imports, so it can be tested away from Supabase (plan.test.ts, under Node).
//
// Snapshot times (UK): every half hour from 08:01 (08:01, 08:30, 09:00 ...) until the day's last off, one 10
// minutes before each race's off ('T-10'), and one at 20:00 for the next day's races ('eve'). Each snapshot
// is one MoviOdds request for the whole horse board, whatever it's for: a half hour and a T-10 that fall
// together share it.

export const FIRST_SLOT = '08:01'
export const SLOT_EVERY_MIN = 30
export const SLOT_WINDOW_MIN = 10 // a half-hour snapshot can still be taken this long after its time
export const T10_MIN = 10 // minutes before the off
export const T10_LATEST_MIN = 3 // ...and no later than this before it
export const EVE_AT = '20:00'
export const EVE_WINDOW_MIN = 10
export const MAX_TRIES = 2 // a snapshot that fails is tried once more, then left
export const MATCH_MIN = 5 // a bet365 race is ours if it starts within this many minutes, at the same course

export type Race = {
  race_id: string // Betfair's win market id
  day: string // UK date of the off
  off_at: string
  course: string
}
export type Runner = { race_id: string; selection_id: string; horse: string; cloth: number | null }
export type Snap = { day: string; slot: string | null; t10: string[] | null; eve: boolean | null; ok: boolean }
export type Plan = { day: string; slot: string | null; t10: string[]; eve: boolean; eveDay: string }

// 'Kauto Star (FR)' and 'KAUTO STAR' -> 'kautostar'. As norm() in ~/horses/live/build_bf.py.
export const norm = (s: unknown) =>
  String(s ?? '').toLowerCase().replace(/\s*\((?:[a-z]{2,3})\)\s*$/, '').replace(/^\d+\.\s*/, '').replace(/[^a-z0-9]/g, '')
export const utcMs = (t: string) => Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(t) ? t : t + 'Z')
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const text = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v))

// UK date and time of an instant: { day: '2026-12-13', hhmm: '09:30' }
export function uk(ms: number) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}` }
}

// The instant a UK date and time is (BST or not).
export function ukAt(day: string, hhmm: string) {
  const [y, m, d] = day.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  const want = Date.UTC(y, m - 1, d, h, mi)
  let t = want
  for (let i = 0; i < 3; i++) {
    const p = uk(t)
    const [py, pm, pd] = p.day.split('-').map(Number)
    const [ph, pmi] = p.hhmm.split(':').map(Number)
    t += want - Date.UTC(py, pm - 1, pd, ph, pmi)
  }
  return t
}

export const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)

// The day's half-hour snapshots up to its last off: 08:01, 08:30, 09:00 ... as { label: '0801', at }.
export function slots(day: string, lastOffMs: number) {
  const out: { label: string; at: number }[] = []
  const first = ukAt(day, FIRST_SLOT)
  for (let at = first, i = 0; at <= lastOffMs && i < 48; i++) {
    out.push({ label: uk(at).hhmm.replace(':', ''), at })
    at = i === 0 ? ukAt(day, '08:30') : at + SLOT_EVERY_MIN * 60000
  }
  return out
}

// What's due now. A snapshot counts as done once it worked, or after MAX_TRIES goes.
export function due(nowMs: number, races: Race[], snaps: Snap[]): Plan {
  const today = uk(nowMs).day
  const mine = snaps.filter((s) => s.day === today)
  const tried = (hit: (s: Snap) => boolean) => {
    const all = mine.filter(hit)
    return all.some((s) => s.ok) || all.length >= MAX_TRIES
  }
  const todays = races.filter((r) => r.day === today)
  const toRun = todays.filter((r) => utcMs(r.off_at) > nowMs)
  let slot: string | null = null
  if (toRun.length) {
    const last = Math.max(...todays.map((r) => utcMs(r.off_at)))
    const s = slots(today, last).filter((x) => x.at <= nowMs && nowMs < x.at + SLOT_WINDOW_MIN * 60000).pop()
    if (s && !tried((x) => x.slot === s.label)) slot = s.label
  }
  const t10 = todays.filter((r) => {
    const off = utcMs(r.off_at)
    return off - T10_MIN * 60000 <= nowMs && nowMs < off - T10_LATEST_MIN * 60000 && !tried((x) => (x.t10 ?? []).includes(r.race_id))
  }).map((r) => r.race_id)
  const eveDay = addDays(today, 1)
  const at = ukAt(today, EVE_AT)
  const eve = at <= nowMs && nowMs < at + EVE_WINDOW_MIN * 60000 && races.some((r) => r.day === eveDay) && !tried((x) => x.eve === true)
  return { day: today, slot, t10, eve, eveDay }
}

export const isDue = (p: Plan) => Boolean(p.slot || p.t10.length || p.eve)

// Each race a plan logs, with its labels: every race still to run for a half hour, the T-10 races, and the
// next day's races for 'eve'.
export function planRaces(p: Plan, races: Race[], nowMs: number) {
  const out = new Map<string, string[]>()
  const add = (id: string, label: string) => out.set(id, [...(out.get(id) ?? []), label])
  if (p.slot) for (const r of races) if (r.day === p.day && utcMs(r.off_at) > nowMs) add(r.race_id, p.slot)
  for (const id of p.t10) add(id, 'T-10')
  if (p.eve) for (const r of races) if (r.day === p.eveDay) add(r.race_id, 'eve')
  return out
}

// How many MoviOdds requests a whole day of snapshots takes: each distinct minute a snapshot falls on, plus the
// night-before one.
export function requestsForDay(day: string, races: Race[]) {
  const todays = races.filter((r) => r.day === day)
  if (!todays.length) return { slots: 0, t10: 0, total: 0 }
  const last = Math.max(...todays.map((r) => utcMs(r.off_at)))
  const s = slots(day, last).map((x) => Math.floor(x.at / 60000))
  const t = todays.map((r) => Math.floor(utcMs(r.off_at) / 60000) - T10_MIN)
  const minutes = new Set([...s, ...t])
  return { slots: s.length, t10: new Set(t).size, total: minutes.size + 1 }
}

// Where a race is run, for comparing Betfair's and bet365's names: two places are the same when one starts with
// the other's first 6 letters ('Stratford' and 'Stratford-on-Avon').
const place = (s: string) => norm(s).replace(/^the/, '')
export const samePlace = (a: string, b: string) => {
  const x = place(a)
  const y = place(b)
  return x.length >= 3 && y.length >= 3 && (x.startsWith(y.slice(0, 6)) || y.startsWith(x.slice(0, 6)))
}

// Which board race each of ours is: the one at the same course starting within MATCH_MIN minutes, on the same
// date. A race of ours two board races could be, or a board race two of ours claim, is left out.
export function matchBoard(board: any[], races: Race[]) {
  const out = new Map<string, any>()
  const claimed = new Map<string, number>()
  for (const r of races) {
    const ymd = r.day.replaceAll('-', '')
    const off = utcMs(r.off_at)
    const hit = board.filter((b: any) =>
      text(b?.race_id) && b.jump_utc && (b.date ?? ymd) === ymd && Math.abs(utcMs(b.jump_utc) - off) <= MATCH_MIN * 60000 &&
      samePlace(b.course ?? '', r.course))
    if (hit.length !== 1) continue
    out.set(r.race_id, hit[0])
    claimed.set(String(hit[0].race_id), (claimed.get(String(hit[0].race_id)) ?? 0) + 1)
  }
  for (const [id, b] of [...out]) if ((claimed.get(String(b.race_id)) ?? 0) > 1) out.delete(id)
  return out
}

// Which board runner each of our runners is: by name, then for any left, by saddlecloth number (a runner the
// names didn't place, at the number Betfair gives). Numbers only once at least half the race matched by name,
// so a race matched wrongly can't take another race's prices by number.
export function matchRunners(board: any[], ours: Runner[]) {
  const out = new Map<string, any>()
  const used = new Set<any>()
  for (const r of ours) {
    const hits = board.filter((b: any) => norm(b?.name) && norm(b.name) === norm(r.horse))
    if (hits.length === 1 && !used.has(hits[0])) {
      out.set(r.selection_id, hits[0])
      used.add(hits[0])
    }
  }
  if (out.size * 2 < ours.length) return out
  for (const r of ours) {
    if (out.has(r.selection_id) || r.cloth === null) continue
    const hits = board.filter((b: any) => !used.has(b) && num(b?.number) === r.cloth)
    if (hits.length === 1) {
      out.set(r.selection_id, hits[0])
      used.add(hits[0])
    }
  }
  return out
}

// bet365's each-way terms for a race, from the board: { places: 3, frac: '1/5', raw: 'E/W 1/5 1-2-3' }.
export function eachWay(b: any) {
  const e = b?.each_way
  if (!e) return { places: null, frac: null, raw: null }
  const frac = num(e.frac_num) !== null && num(e.frac_den) ? `${num(e.frac_num)}/${num(e.frac_den)}` : null
  return { places: num(e.places), frac, raw: text(e.raw) }
}

// One Betfair runner's prices from listMarketBook: best back, best lay, last traded, status.
export function bfPrices(r: any) {
  const p = (x: any) => {
    const v = num(x?.price)
    return v !== null && v > 1 ? v : null
  }
  return {
    back: p(r?.ex?.availableToBack?.[0]),
    lay: p(r?.ex?.availableToLay?.[0]),
    ltp: num(r?.lastPriceTraded) && Number(r.lastPriceTraded) > 1 ? Number(r.lastPriceTraded) : null,
    status: text(r?.status),
  }
}

export type PriceRow = {
  race_id: string
  selection_id: string
  label: string
  day: string
  taken_at: string
  horse: string
  site: string | null
  b365_win: number | null
  b365_frac: string | null
  b365_places: number | null
  b365_ew_frac: string | null
  b365_ew_raw: string | null
  b365_scratched: boolean | null
  b365_suspended: boolean | null
  b365_price_ts: string | null
  b365_source: string | null
  bf_back: number | null
  bf_lay: number | null
  bf_ltp: number | null
  bf_status: string | null
  bf_place_back: number | null
  bf_place_lay: number | null
  bf_place_ltp: number | null
  nonrunner: boolean
}

// The rows one snapshot saves: one per runner of each race it logs, per label. `books` are Betfair's market books
// by market id; `placeIds` each race's place market id. `terms`: board races from another site whose each-way
// terms are used instead, where they have some (bet365.com's, at the pick times).
export function priceRows(
  labels: Map<string, string[]>, races: Race[], runners: Runner[], matched: Map<string, any>,
  books: Map<string, any>, placeIds: Map<string, string | null>, takenAt: string, site: string | null,
  terms: Map<string, any> = new Map(),
) {
  const rows: PriceRow[] = []
  const byId = new Map(races.map((r) => [r.race_id, r]))
  for (const [raceId, ls] of labels) {
    const race = byId.get(raceId)
    if (!race) continue
    const ours = runners.filter((r) => r.race_id === raceId)
    const b = matched.get(raceId)
    const ew = eachWay(terms.get(raceId)?.each_way ? terms.get(raceId) : b)
    const mine = matchRunners(b?.runners ?? [], ours)
    const win = books.get(raceId)
    const plc = books.get(placeIds.get(raceId) ?? '')
    for (const r of ours) {
      const x = mine.get(r.selection_id)
      const w = bfPrices((win?.runners ?? []).find((y: any) => String(y.selectionId) === r.selection_id))
      const p = bfPrices((plc?.runners ?? []).find((y: any) => String(y.selectionId) === r.selection_id))
      const odds = num(x?.win_odds)
      const row = {
        race_id: raceId, selection_id: r.selection_id, day: race.day, taken_at: takenAt, horse: r.horse, site: b ? site : null,
        b365_win: odds !== null && odds > 1 ? odds : null, b365_frac: text(x?.win_frac),
        b365_places: b ? ew.places : null, b365_ew_frac: b ? ew.frac : null, b365_ew_raw: b ? ew.raw : null,
        b365_scratched: x ? x.scratched === true : null, b365_suspended: x ? x.suspended === true : null,
        b365_price_ts: text(x?.price_ts), b365_source: text(x?.price_source),
        bf_back: w.back, bf_lay: w.lay, bf_ltp: w.ltp, bf_status: w.status,
        bf_place_back: p.back, bf_place_lay: p.lay, bf_place_ltp: p.ltp,
        nonrunner: w.status === 'REMOVED' || x?.scratched === true,
      }
      for (const label of ls) rows.push({ ...row, label })
    }
  }
  return rows
}

// Counts for the one-off check and the log lines: how much of our card the board covers.
export function coverage(board: any[], races: Race[], runners: Runner[]) {
  const matched = matchBoard(board, races)
  let ours = 0, found = 0, priced = 0, partly = 0, unpriced = 0
  const sources: Record<string, number> = {}
  const terms: Record<string, number> = {}
  for (const r of races) {
    const b = matched.get(r.race_id)
    const list = runners.filter((x) => x.race_id === r.race_id)
    ours += list.length
    if (!b) continue
    const ew = eachWay(b)
    terms[ew.raw ?? 'none'] = (terms[ew.raw ?? 'none'] ?? 0) + 1
    const m = matchRunners(b.runners ?? [], list)
    found += m.size
    let p = 0
    for (const x of m.values()) {
      if (num(x.win_odds) !== null && !x.scratched) p++
      const s = text(x.price_source) ?? 'none'
      sources[s] = (sources[s] ?? 0) + 1
    }
    priced += p
    // part priced: the board race itself has runners still in it with no price (so one request isn't the field)
    const gaps = (b.runners ?? []).filter((x: any) => !x.scratched && num(x.win_odds) === null).length
    unpriced += gaps
    if (gaps || !(b.runners ?? []).length) partly++
  }
  return {
    races: races.length, races_on_board: matched.size, runners: ours, runners_found: found, runners_priced: priced,
    races_part_priced: partly, board_runners_unpriced: unpriced, price_sources: sources, each_way: terms,
  }
}

// Betfair's race type -> ours: 'chase', 'hurdle' or 'nh flat'; null for anything that isn't jumps. Betfair's
// raceType when it names a jumps race, else the market name ('2m4f Hcap Chs', '2m Nov Hrd', '2m NHF'). The name
// has the last word because raceType isn't always a jumps type on a jumps race ('NO_VALUE' when Betfair hasn't
// mapped one): Plumpton's 15:30 NH flat race on 14 Dec was left out of the list that way. A flat race's name never
// says Chs, Hrd or NHF.
export function jumpsType(raceType: unknown, name: unknown) {
  const t = String(raceType ?? '').toLowerCase()
  if (/chase|steeple|cross country/.test(t)) return 'chase'
  if (/hurdle/.test(t)) return 'hurdle'
  if (/bumper|nh flat/.test(t)) return 'nh flat'
  const n = String(name ?? '')
  if (/\b(chs|chase)\b/i.test(n)) return 'chase'
  if (/\b(hrd|hurdle)\b/i.test(n)) return 'hurdle'
  if (/\b(i?nhf|bumper|nh flat)\b/i.test(n)) return 'nh flat'
  return null
}

export const isHandicap = (name: unknown) => /\b(hcap|handicap)\b/i.test(String(name ?? ''))
export const distanceOf = (name: unknown) => String(name ?? '').match(/^\s*((?:\d+m)?(?:\d+f)?(?:\d+y)?)\b/)?.[1] || null
