// Runs index.ts through a day against a fake Supabase, Betfair and MoviOdds. Node 23.6+ (no packages):
//   node supabase/functions/horses/index.test.ts
// Counts the MoviOdds requests it makes, and checks what lands in each table.
import { register } from 'node:module'

// index.ts imports supabase-js from jsr:, which Node can't load: point it at the fake below.
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec.startsWith('jsr:@supabase/supabase-js')) return { url: 'data:text/javascript,export const createClient = (...a) => globalThis.fakeClient(...a)', shortCircuit: true }
  return next(spec, ctx)
}`))

let failures = 0
const check = (what: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures++
}

// ---- a fake Supabase: tables in memory, the query calls index.ts uses
const KEYS: Record<string, string[]> = {
  horse_races: ['race_id'], horse_runners: ['race_id', 'selection_id'], horse_prices: ['race_id', 'selection_id', 'label'],
  horse_results: ['race_id', 'selection_id'], horse_state: ['key'], gh_bf_session: ['id'], horse_snapshots: ['id'],
}
const db: Record<string, any[]> = Object.fromEntries(Object.keys(KEYS).map((k) => [k, []]))
let nextId = 1
const view = (t: string) => t === 'horse_moviodds_days'
  ? Object.values(db.horse_snapshots.reduce((a: any, s: any) => {
    const d = new Date(s.taken_at).toISOString().slice(0, 10)
    a[d] = { utc_day: d, requests: (a[d]?.requests ?? 0) + s.requests }
    return a
  }, {}))
  : db[t]
class Q {
  filters: ((r: any) => boolean)[] = []
  op = 'select'
  payload: any = null
  opts: any = {}
  orders: string[] = []
  rng: [number, number] | null = null
  single = false
  t: string
  constructor(t: string) { this.t = t }
  select() { return this }
  eq(k: string, v: unknown) { this.filters.push((r) => r[k] === v); return this }
  gte(k: string, v: any) { this.filters.push((r) => r[k] !== null && r[k] !== undefined && String(r[k]) >= String(v)); return this }
  lte(k: string, v: any) { this.filters.push((r) => r[k] !== null && r[k] !== undefined && String(r[k]) <= String(v)); return this }
  lt(k: string, v: any) { this.filters.push((r) => r[k] !== null && r[k] !== undefined && String(r[k]) < String(v)); return this }
  is(k: string, v: unknown) { this.filters.push((r) => (r[k] ?? null) === v); return this }
  in(k: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[k])); return this }
  order(k: string) { this.orders.push(k); return this }
  range(a: number, b: number) { this.rng = [a, b]; return this }
  maybeSingle() { this.single = true; return this }
  upsert(rows: any, opts: any = {}) { this.op = 'upsert'; this.payload = Array.isArray(rows) ? rows : [rows]; this.opts = opts; return this }
  insert(row: any) { this.op = 'insert'; this.payload = Array.isArray(row) ? row : [row]; return this }
  update(obj: any) { this.op = 'update'; this.payload = obj; return this }
  then(ok: (v: any) => void) { ok(this.run()) }
  run() {
    const t = this.t
    if (this.op === 'select') {
      let rows = view(t).filter((r) => this.filters.every((f) => f(r)))
      for (const k of [...this.orders].reverse()) rows = [...rows].sort((a, b) => String(a[k]).localeCompare(String(b[k])))
      if (this.rng) rows = rows.slice(this.rng[0], this.rng[1] + 1)
      return { data: this.single ? rows[0] ?? null : structuredClone(rows), error: null }
    }
    if (this.op === 'insert') {
      for (const r of this.payload) db[t].push({ id: nextId++, ...structuredClone(r) })
      return { data: null, error: null }
    }
    if (this.op === 'update') {
      for (const r of db[t].filter((r) => this.filters.every((f) => f(r)))) Object.assign(r, structuredClone(this.payload))
      return { data: null, error: null }
    }
    const keys = (this.opts.onConflict ?? KEYS[t].join(',')).split(',')
    for (const r of this.payload) {
      const hit = db[t].find((x) => keys.every((k: string) => x[k] === r[k]))
      if (hit) { if (!this.opts.ignoreDuplicates) Object.assign(hit, structuredClone(r)) } else db[t].push(structuredClone(r))
    }
    return { data: null, error: null }
  }
}
// Storage: what's uploaded, by bucket/path
const stored = new Map<string, { size: number; opts: any }>()
;(globalThis as any).fakeClient = () => ({
  from: (t: string) => new Q(t),
  storage: { from: (b: string) => ({ upload: async (path: string, bytes: Uint8Array, opts: any) => (stored.set(`${b}/${path}`, { size: bytes.length, opts }), { error: null }) }) },
})

// ---- the clock
let NOW = Date.parse('2026-12-13T06:00:00Z')
const realNow = Date.now
Date.now = () => NOW
const RealDate = Date
;(globalThis as any).Date = class extends RealDate {
  constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(NOW) }
  static now() { return NOW }
} as any

// ---- Deno
let handler: (req: Request) => Promise<Response> = async () => new Response()
;(globalThis as any).Deno = {
  env: { get: (k: string) => ({ GH_CRON_SECRET: 's', SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', BETFAIR_APP_KEY: 'a', BETFAIR_USERNAME: 'n', BETFAIR_PASSWORD: 'p', MOVIODDS_API_KEY: 'm' } as any)[k] },
  serve: (h: any) => { handler = h },
}

// ---- fake Betfair: three GB jumps races today (one handicap chase), a Flat race, tomorrow one jumps race
const iso = (s: string) => new RealDate(s).toISOString()
const market = (id: string, ev: string, start: string, name: string, type: string, raceType: string) => ({
  marketId: id, marketName: name, marketStartTime: iso(start), event: { id: ev, venue: ev === 'E1' || ev === 'E3' ? 'Ludlow' : 'Market Rasen' },
  description: { marketType: type, raceType },
})
const MARKETS = [
  market('1.1', 'E1', '2026-12-13T12:40:00Z', '2m4f Hcap Chs', 'WIN', 'Chase'), market('1.11', 'E1', '2026-12-13T12:40:00Z', 'To Be Placed', 'PLACE', 'Chase'),
  market('1.2', 'E1', '2026-12-13T13:15:00Z', '2m Nov Hrd', 'WIN', 'Hurdle'), market('1.21', 'E1', '2026-12-13T13:15:00Z', 'To Be Placed', 'PLACE', 'Hurdle'),
  market('1.3', 'E2', '2026-12-13T13:50:00Z', '2m NHF', 'WIN', 'NH Flat'),
  market('1.4', 'E2', '2026-12-13T14:20:00Z', '7f Hcap', 'WIN', 'Flat'),
  market('1.5', 'E3', '2026-12-14T12:30:00Z', '3m Hcap Hrd', 'WIN', 'Hurdle'),
]
const RUNNERS: Record<string, [number, string, number][]> = {
  '1.1': [[11, 'Turbocharged', 1], [12, 'Eastern Fire', 2], [13, 'Gone Away', 3]],
  '1.2': [[21, 'Alpha', 1], [22, 'Bravo', 2]],
  '1.3': [[31, 'Charlie', 1], [32, 'Delta', 2]],
  '1.5': [[51, 'Echo', 1]],
}
let closed = new Set<string>()
const betfair: any[] = []
async function fakeBetfair(method: string, p: any) {
  betfair.push(method)
  if (method === 'listMarketCatalogue') {
    if (p.filter.marketIds) {
      return p.filter.marketIds.map((id: string) => ({
        marketId: id, runners: (RUNNERS[id] ?? []).map(([sel, name, cloth]) => ({ selectionId: sel, runnerName: name, metadata: { CLOTH_NUMBER: String(cloth), JOCKEY_NAME: 'J', TRAINER_NAME: 'T', WEIGHT_VALUE: '160', OFFICIAL_RATING: 'None', AGE: '7', FORM: '1-2' } })),
      }))
    }
    const from = p.filter.marketStartTime.from
    const to = p.filter.marketStartTime.to
    return MARKETS.filter((m) => m.marketStartTime >= from && m.marketStartTime < to)
  }
  if (method === 'listMarketBook') {
    return p.marketIds.map((id: string) => {
      const win = id.length === 3 ? id : id.slice(0, 3)
      const rs = RUNNERS[win] ?? []
      if (closed.has(win)) {
        return {
          marketId: id, status: 'CLOSED', numberOfWinners: id.length === 3 ? 1 : 2,
          runners: rs.map(([sel], i) => ({ selectionId: sel, status: sel === 13 ? 'REMOVED' : id.length === 3 ? (i === 0 ? 'WINNER' : 'LOSER') : (i < 2 ? 'WINNER' : 'LOSER'), sp: { actualSP: id.length === 3 ? 4.5 + i : 1.8 + i } })),
        }
      }
      return {
        marketId: id, status: 'OPEN',
        runners: rs.map(([sel], i) => ({ selectionId: sel, status: sel === 13 ? 'REMOVED' : 'ACTIVE', lastPriceTraded: id.length === 3 ? 4 + i : 1.5 + i, ex: { availableToBack: [{ price: 3.9 + i }], availableToLay: [{ price: 4.1 + i }] } })),
      }
    })
  }
  throw new Error('unexpected Betfair call ' + method)
}

// ---- fake MoviOdds: the UK horse board
let comOn = true
const moviodds: string[] = []
// The default site (bet365.com.au) prices every race, with terms as '3 Places'; bet365.com has the UK terms but,
// as on 13 Dec, not every race's runners.
const AU_EW = { places: 3, frac_num: null, frac_den: null, raw: '3 Places' }
const UK_EW = { places: 3, frac_num: 1, frac_den: 5, raw: 'E/W 1/5 1-2-3' }
const brace = (id: string, course: string, jump: string, date: string, rs: [number, string, number | null][], ew: any = AU_EW) => ({
  race_id: id, course, date, jump_utc: jump, status: 'open', going: 'Soft', class: '3', distance: '2m4f',
  ...(ew ? { each_way: ew } : {}),
  runners: rs.map(([n, name, odds]) => ({ number: n, name, win_odds: odds, win_frac: odds ? `${odds - 1}/1` : null, scratched: name === 'Gone Away', suspended: false, price_source: 'pm' })),
})
const BOARD = {
  races: [
    brace('901', 'Ludlow', '2026-12-13T12:40:00Z', '20261213', [[1, 'Turbocharged (IRE)', 5], [2, 'Eastern Fire', 7], [3, 'Gone Away', null]]),
    brace('902', 'Ludlow', '2026-12-13T13:15:00Z', '20261213', [[1, 'Alpha', 3], [2, 'Bravo', 2]]),
    brace('903', 'Market Rasen', '2026-12-13T13:50:00Z', '20261213', [[1, 'Charlie', 2], [2, 'Delta', null]], null),
    brace('905', 'Ludlow', '2026-12-14T12:30:00Z', '20261214', [[1, 'Echo', 4]]),
    brace('999', 'Flemington', '2026-12-13T03:00:00Z', '20261213', [[1, 'Aussie', 3]]),
  ],
}
const COM = {
  races: [
    brace('901', 'Ludlow', '2026-12-13T12:40:00Z', '20261213', [[1, 'Turbocharged (IRE)', 5], [2, 'Eastern Fire', 7], [3, 'Gone Away', null]], UK_EW),
    brace('902', 'Ludlow', '2026-12-13T13:15:00Z', '20261213', [], null),
  ],
}
globalThis.fetch = (async (url: any, init: any = {}) => {
  const u = String(url)
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
  if (u.includes('identitysso')) return json({ status: 'SUCCESS', token: 'tok' })
  if (u.includes('api.betfair.com')) return json(await fakeBetfair(u.split('/').filter(Boolean).pop()!, JSON.parse(init.body)))
  if (u.startsWith('https://moviodds.com/racing?code=horse')) {
    moviodds.push(u)
    if (u.includes('site=com') && !comOn) return json({ error: 'site=com is not enabled on this server' }, 400)
    return json(u.includes('site=com') ? COM : BOARD)
  }
  if (u.startsWith('https://promo.betfair.com/betfairsp/prices/')) {
    promoCalls.push(u.split('/').pop()!)
    const body = promo.get(u.split('/').pop()!)
    return body === undefined ? new Response('Not Found', { status: 404 }) : new Response(body)
  }
  throw new Error('unexpected fetch ' + u)
}) as any
// fake Betfair daily files: name -> body (none out until a test puts one here)
const promo = new Map<string, string>()
const promoCalls: string[] = []
const bfFile = (day: string) => `event_id,menu_hint,event_name,event_dt,selection_id,selection_name,win_lose,bsp\n1,Ludlow,2m Hrd,${day} 12:40,11,Turbocharged,1,4.5\n`

await import('./index.ts')
const run = async (at: string, body: unknown = {}) => {
  NOW = RealDate.parse(at)
  const r = await handler(new Request('http://x', { method: 'POST', headers: { 'x-cron-secret': 's' }, body: JSON.stringify(body) }))
  return { status: r.status, body: await r.json() }
}
const log = console.log
const quiet = async (at: string, body: unknown = {}) => {
  console.log = () => {}
  try { return await run(at, body) } finally { console.log = log }
}

// ---- the day
let r = await run('2026-12-13T06:00:00Z', {}, )
check('06:00: races saved, nothing due', r.status === 200 && r.body.snapshot === 'nothing due' && db.horse_races.length === 3, r.body)
check('only jumps, with types, handicap and place market', db.horse_races.map((x) => `${x.race_id}:${x.race_type}:${x.handicap}:${x.place_market_id}`).join(' ') ===
  '1.1:chase:true:1.11 1.2:hurdle:false:1.21 1.3:nh flat:false:null', db.horse_races)
check('runners with Betfair details', db.horse_runners.length === 7 && db.horse_runners.find((x) => x.selection_id === '11')?.cloth === 1 && db.horse_runners[0].official_rating === null && db.horse_runners[0].weight_lbs === 160)
r = await run('2026-12-13T06:01:00Z')
check('06:01: race list not saved again', r.body.races === 'saved recently' && moviodds.length === 0, r.body)

for (let m = 2; m <= 60; m++) await quiet(new RealDate(RealDate.parse('2026-12-13T07:00:00Z') + m * 60000).toISOString())
check('no MoviOdds requests before 08:01', moviodds.length === 0, moviodds.length)
r = await run('2026-12-13T08:01:00Z')
check('08:01: one request, the default board, a row per runner', moviodds.length === 1 && !moviodds[0].includes('site=') && db.horse_prices.length === 7, { m: moviodds, n: db.horse_prices.length, b: r.body })
const p = (sel: string, label: string) => db.horse_prices.find((x) => x.selection_id === sel && x.label === label)
check('bet365 and Betfair prices in the row', p('11', '0801')?.b365_win === 5 && p('11', '0801')?.b365_places === 3 && p('11', '0801')?.bf_ltp === 4 &&
  p('11', '0801')?.bf_place_ltp === 1.5 && p('11', '0801')?.site === 'com.au' && p('11', '0801')?.b365_ew_raw === '3 Places' && p('11', '0801')?.b365_ew_frac === null, p('11', '0801'))
check('non-runner flagged', p('13', '0801')?.nonrunner === true && p('12', '0801')?.nonrunner === false)
check('no each-way terms: empty', p('31', '0801')?.b365_places === null && p('31', '0801')?.b365_win === 2 && p('32', '0801')?.b365_win === null)
check("the race gets bet365's details", db.horse_races.find((x) => x.race_id === '1.1')?.mv_race_id === '901' && db.horse_races.find((x) => x.race_id === '1.1')?.ew_raw === '3 Places')
await run('2026-12-13T08:02:00Z')
check('08:02: nothing more', moviodds.length === 1)

// the rest of the day, minute by minute
for (let t = RealDate.parse('2026-12-13T08:03:00Z'); t <= RealDate.parse('2026-12-13T21:59:00Z'); t += 60000) {
  if (t === RealDate.parse('2026-12-13T12:47:00Z')) closed = new Set(['1.1'])
  if (t === RealDate.parse('2026-12-13T14:07:00Z')) closed = new Set(['1.1', '1.2', '1.3'])
  await quiet(new RealDate(t).toISOString())
}
const labels = [...new Set(db.horse_prices.map((x) => x.label))]
check('half hours to the last off (13:50), T-10s and the evening', labels.join(' ') ===
  '0801 0830 0900 0930 1000 1030 1100 1130 1200 1230 T-10 1300 1330 eve', labels)
check('MoviOdds: 12 half hours + 2 T-10s on their own + 1 evening + bet365.com at 09:30 and 11:00 = 17', moviodds.length === 17, moviodds.length)
const snaps = db.horse_snapshots
check('every snapshot ok; two requests at the pick times, one otherwise', snaps.length === 15 &&
  snaps.every((s) => s.ok && s.requests === (s.slot === '0930' || s.slot === '1100' ? 2 : 1)) && moviodds.filter((u) => u.includes('site=com')).length === 2, snaps)
check('09:30: the UK terms where bet365.com has them, the default board\'s elsewhere',
  p('11', '0930')?.b365_ew_raw === 'E/W 1/5 1-2-3' && p('11', '0930')?.b365_ew_frac === '1/5' && p('11', '0930')?.b365_win === 5 &&
  p('21', '0930')?.b365_ew_raw === '3 Places' && p('21', '0930')?.b365_win === 3 && snaps.find((s) => s.slot === '0930')?.note === 'bet365.com terms for 1 races',
  [p('11', '0930'), p('21', '0930')])
check("10:00 rows: the default board's terms again; the race keeps bet365.com's", p('11', '1000')?.b365_ew_raw === '3 Places' &&
  db.horse_races.find((x) => x.race_id === '1.1')?.ew_raw === 'E/W 1/5 1-2-3' && db.horse_races.find((x) => x.race_id === '1.2')?.ew_raw === '3 Places')
check('T-10 rows for every race', ['1.1', '1.2', '1.3'].every((id) => db.horse_prices.some((x) => x.race_id === id && x.label === 'T-10')))
check('12:30 shared with the 12:40 T-10', snaps.some((s) => s.slot === '1230' && s.t10?.join() === '1.1'))
check("13:30 doesn't log the races already off", !db.horse_prices.some((x) => x.label === '1330' && x.race_id !== '1.3'))
check('eve logs tomorrow', db.horse_prices.filter((x) => x.label === 'eve').map((x) => x.horse).join() === 'Echo' && db.horse_races.some((x) => x.race_id === '1.5'))
const res = (sel: string) => db.horse_results.find((x) => x.selection_id === sel)
check('results: winner, placed, BSPs, non-runner', res('11')?.bf_won === true && res('11')?.bsp === 4.5 && res('11')?.bf_placed === true && res('11')?.place_bsp === 1.8 &&
  res('12')?.bf_won === false && res('12')?.bf_placed === true && res('13')?.nonrunner === true, db.horse_results)
check('field at the off leaves out the non-runner', db.horse_races.find((x) => x.race_id === '1.1')?.field_at_off === 2 && db.horse_races.find((x) => x.race_id === '1.1')?.bf_places === 2)
check('no place market: placed left empty', res('31')?.bf_placed === null && res('31')?.bf_won === true)
check('every race resulted', db.horse_races.filter((x) => x.day === '2026-12-13').every((x) => x.bf_result_at))
const calls = betfair.filter((x) => x === 'listMarketCatalogue').length
check('Betfair race list about every 30 minutes', calls >= 50 && calls <= 70, calls)

// ---- the next day, with bet365.com off at MoviOdds
Object.keys(db).forEach((k) => (db[k] = []))
moviodds.length = 0
comOn = false
closed = new Set()
await quiet('2026-12-14T06:00:00Z')
MARKETS.push(market('1.6', 'E3', '2026-12-14T13:30:00Z', '2m Hrd', 'WIN', 'Hurdle'))
RUNNERS['1.6'] = [[61, 'Foxtrot', 1]]
await quiet('2026-12-14T07:00:00Z') // a fresh list with the 13:30
r = await run('2026-12-14T08:01:00Z')
check('a race not on the board: logged with Betfair only, no site', moviodds.length === 1 && db.horse_prices.find((x) => x.horse === 'Foxtrot')?.site === null &&
  db.horse_prices.find((x) => x.horse === 'Foxtrot')?.bf_ltp === 4, db.horse_prices)
await quiet('2026-12-14T08:30:00Z')

// ---- MoviOdds failing: tried twice, then left
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: any, init: any) => String(url).includes('moviodds') ? (moviodds.push(String(url)), new Response('{}', { status: 503 })) : realFetch(url, init)) as any
r = await quiet('2026-12-14T09:00:00Z')
await quiet('2026-12-14T09:01:00Z')
await quiet('2026-12-14T09:02:00Z')
check('a failing MoviOdds: tried twice, then left', moviodds.length === 4 && db.horse_snapshots.filter((s) => s.slot === '0900' && !s.ok).length === 2 && r.status === 500, moviodds.length)
globalThis.fetch = realFetch

r = await run('2026-12-14T09:30:00Z')
const s930 = db.horse_snapshots.find((s) => s.slot === '0930')
check('bet365.com off at 09:30: the snapshot still works, 2 requests counted, the default terms kept', moviodds.length === 6 && s930?.ok && s930.requests === 2 &&
  s930.note === 'com off' && db.horse_prices.find((x) => x.label === '0930' && x.horse === 'Foxtrot') && db.horse_races.find((x) => x.race_id === '1.5')?.ew_raw === '3 Places', s930)

// ---- the caps
db.horse_snapshots.push({ id: 999, day: '2026-12-14', taken_at: '2026-12-14T09:40:00Z', slot: 'x', ok: true, requests: 2600 })
r = await run('2026-12-14T10:00:00Z')
check('at the monthly cap: skipped', String(r.body.snapshot).startsWith('skipped') && moviodds.length === 6, r.body)
db.horse_snapshots.pop()

// ---- the check
comOn = true
r = await run('2026-12-14T10:30:00Z', { check: true })
const com = r.body.com
check('check: 2 requests, counts for both sites', r.body.moviodds_requests_this_check === 2 && moviodds.length === 8 && com?.today?.races === 2 && com?.today?.races_on_board === 0 &&
  r.body['com.au (default)']?.today?.races === 2 && r.body['com.au (default)']?.today?.races_on_board === 1 && r.body['com.au (default)']?.today?.runners_priced === 1, r.body)
check('check: the day\'s requests worked out', r.body.requests_for_today?.total > 0 && db.horse_snapshots.at(-1).slot === 'check' && db.horse_snapshots.at(-1).requests === 2, r.body.requests_for_today)
const text = JSON.stringify(r.body)
check('check answer has no horse names or prices', !/Echo|Foxtrot|Turbo|win_odds|"5"/.test(text), text)

// ---- Betfair's daily files, saved to Storage for the morning job: 13 and 14 Dec still without them
Object.keys(db).forEach((k) => (db[k] = []))
db.horse_races.push(
  { race_id: '1.1', day: '2026-12-13', off_at: '2026-12-13T12:40:00Z', file_done_at: null },
  { race_id: '1.2', day: '2026-12-13', off_at: '2026-12-13T13:15:00Z', file_done_at: null },
  { race_id: '1.5', day: '2026-12-14', off_at: '2026-12-14T12:30:00Z', file_done_at: null },
  { race_id: '1.7', day: '2026-12-12', off_at: '2026-12-12T12:30:00Z', file_done_at: '2026-12-13T07:10:00Z' }, // done
  { race_id: '1.8', day: '2026-12-06', off_at: '2026-12-06T12:30:00Z', file_done_at: null }, // too long ago
)
promo.set('dwbfpricesukwin14122026.csv', bfFile('13-12-2026'))
promo.set('dwbfpricesukplace14122026.csv', bfFile('13-12-2026'))
r = await quiet('2026-12-15T06:09:00Z')
check('files: not looked for off the quarter-hour', r.body.files === undefined && promoCalls.length === 0, r.body)
r = await quiet('2026-12-15T06:08:00Z')
check("files: 13 Dec's saved under the morning job's names, 14 Dec's not out yet",
  r.status === 200 && stored.has('horses/betfair/dwbfpricesukwin_14122026.csv') && stored.has('horses/betfair/dwbfpricesukplace_14122026.csv') &&
  stored.size === 2 && stored.get('horses/betfair/dwbfpricesukwin_14122026.csv')?.opts?.upsert === true &&
  db.horse_state.some((x) => x.key === 'bf_files_2026-12-13') && /1 saved now.*1 not out yet \(404\)/.test(r.body.files) &&
  promoCalls.join() === 'dwbfpricesukwin14122026.csv,dwbfpricesukplace14122026.csv,dwbfpricesukwin15122026.csv', { files: r.body.files, promoCalls })
promo.set('dwbfpricesukwin15122026.csv', '<html>' + 'Please wait. '.repeat(30) + '</html>')
promoCalls.length = 0
r = await quiet('2026-12-15T06:23:00Z')
check("files: 13 Dec's not asked for again; a page instead of the file isn't saved",
  promoCalls.join() === 'dwbfpricesukwin15122026.csv' && stored.size === 2 && /1 saved before.*not out yet \(no rows\)/.test(r.body.files), { files: r.body.files, promoCalls })
promo.set('dwbfpricesukwin15122026.csv', bfFile('14-12-2026'))
promo.set('dwbfpricesukplace15122026.csv', bfFile('14-12-2026'))
r = await quiet('2026-12-15T06:38:00Z')
check("files: 14 Dec's saved once out", stored.has('horses/betfair/dwbfpricesukplace_15122026.csv') && stored.size === 4 && /1 saved now, 1 saved before$/.test(r.body.files), r.body.files)
db.horse_races.forEach((x) => (x.file_done_at = 'x'))
promoCalls.length = 0
r = await quiet('2026-12-15T06:53:00Z')
check('files: nothing asked for once the morning job has read them', r.body.files === 'no day waiting for its files' && promoCalls.length === 0, r.body.files)

// ---- not allowed without the secret
const denied = await handler(new Request('http://x', { method: 'POST', headers: { 'x-cron-secret': 'wrong' }, body: '{}' }))
check('wrong secret: refused', denied.status === 401)

Date.now = realNow
console.log(failures ? `\n${failures} FAILED` : '\nall passed')
if (failures) process.exit(1)
