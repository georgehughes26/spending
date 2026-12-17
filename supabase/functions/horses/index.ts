// horses: the price log for UK jumps racing (Phase 1 of ~/horses/HORSES_SPEC.md). Paper only: nothing is bet.
// Runs from a Supabase server in London (Betfair blocks GitHub's US servers), started every minute by
// supabase/horses_timer.sql. Each run:
//   1. every 30 minutes, saves Betfair's list of today's GB jumps races (chases, hurdles, bumpers) and their
//      runners: horse_races, horse_runners. From 19:00 UK, tomorrow's too.
//   2. when a snapshot is due (plan.ts: every half hour from 08:01 to the last off, 10 minutes before each off,
//      and 20:00 for tomorrow), asks MoviOdds once for bet365's whole horse board and Betfair for each race's
//      win and place prices, and saves a row per runner: horse_prices. At the pick times (09:30, 11:00) it also
//      asks for bet365.com's board, for the UK each-way terms. Each snapshot is one row in horse_snapshots, with
//      the MoviOdds requests it made, which the daily and monthly caps count.
//   3. every 5 minutes, Betfair's same-day results for races that are over: winners, placed (the place
//      market) and non-runners: horse_results. Betfair SPs too, in theory: the delayed app key has never given one
//      (none in 546 runners, 13 to 17 Dec 2026). The morning job (horses/results.py) adds positions and SPs from
//      Sporting Life.
//   4. every 15 minutes from 06:00 UK, Betfair's daily files (win and place: the Betfair SPs) for any of the last
//      few days still without them, saved to Storage (bucket horses, betfair/) for the morning job, which can't
//      download them itself from GitHub.
// POST {"check": true} instead: one look at the board (bet365.com, and the default site to compare), saving
// nothing but the request count, and answering with counts: how many of today's races and runners the board
// has priced, the each-way terms, and how many MoviOdds requests a day of snapshots takes.
// Secrets: the greyhound function's (BETFAIR_APP_KEY, BETFAIR_USERNAME, BETFAIR_PASSWORD, GH_CRON_SECRET,
// MOVIODDS_API_KEY). Logs show counts only: no horses, prices or keys.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import {
  addDays, coverage, distanceOf, due, eachWay, isDue, isHandicap, jumpsType, matchBoard, matchRunners, planRaces, priceRows,
  requestsForDay, type Race, type Runner, type Snap, uk, ukAt, utcMs,
} from './plan.ts'

const API = 'https://api.betfair.com/exchange/betting/rest/v1.0/'
const LOGIN = 'https://identitysso.betfair.com/api/login'
const HORSE_RACING = '7'
const MOVIODDS = 'https://moviodds.com/racing?code=horse'
// Prices come from MoviOdds' default board (bet365.com.au). It prices the whole field, at bet365.com's prices: the
// check on 13 Dec had 104 of 104 runners priced on both the same, while bet365.com's board (the UK site) had
// runners for only 11 of the 19 races. bet365.com is asked as well at the pick times for the UK each-way terms
// ('E/W 1/5 1-2-3': the default board says only '3 Places').
const PRICE_SITE = 'com.au'
const TERMS_SITE = 'com'
const TERMS_AT = new Set(['0930', '1100'])
const DAY_MAX = 90 // MoviOdds requests a day for horses, at most (a winter day takes about 35, Boxing Day about 70)
const MONTH_MAX = 2600 // ...and a month (UTC, as MoviOdds counts). The account has 5,000; the dogs use about 1,800.
const REFRESH_MIN = 30 // Betfair's race list is saved again after this long
const TOMORROW_FROM = '19:00' // from then, tomorrow's races are saved too, for the 20:00 snapshot
const RESULTS_EVERY_MIN = 5
const BF_FILES = 'https://promo.betfair.com/betfairsp/prices/dwbfpricesuk' // + win|place + ddmmyyyy + .csv
const FILES_FROM = '06:00' // UK time: Betfair's files for yesterday are asked for from then...
const FILES_EVERY_MIN = 15 // ...this often, until they're in
const FILES_DAYS = 6 // days back: horses/results.py looks back 5 days, and yesterday
const PAGE = 1000

const env = (k: string) => {
  const v = Deno.env.get(k)
  if (!v) throw new Error(`Missing secret ${k}`)
  return v
}
type Sb = ReturnType<typeof createClient>
const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

// ---- Betfair (as the greyhound function, sharing its saved login)

async function login(): Promise<string> {
  const r = await fetch(LOGIN, {
    method: 'POST',
    headers: { 'X-Application': env('BETFAIR_APP_KEY'), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: env('BETFAIR_USERNAME'), password: env('BETFAIR_PASSWORD') }),
  })
  const j = await r.json()
  if (j.status !== 'SUCCESS') throw new Error('Betfair login failed')
  return j.token
}

async function session(sb: Sb, fresh = false): Promise<string> {
  if (!fresh) {
    const { data } = await sb.from('gh_bf_session').select('token, created_at').eq('id', 1).maybeSingle()
    if (data && Date.now() - new Date(data.created_at).getTime() < 3 * 3600 * 1000) return data.token
  }
  const token = await login()
  await sb.from('gh_bf_session').upsert({ id: 1, token, created_at: new Date().toISOString() })
  return token
}

let TOKEN = ''
async function api(sb: Sb, method: string, params: unknown, retried = false): Promise<any> {
  if (!TOKEN) TOKEN = await session(sb)
  const r = await fetch(API + method + '/', {
    method: 'POST',
    headers: { 'X-Application': env('BETFAIR_APP_KEY'), 'X-Authentication': TOKEN, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(params),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok || j?.faultcode || j?.detail) {
    if (/INVALID_SESSION_INFORMATION|NO_SESSION/.test(JSON.stringify(j)) && !retried) {
      TOKEN = await session(sb, true)
      return api(sb, method, params, true)
    }
    throw new Error(`Betfair ${method} failed (${r.status})`)
  }
  return j
}

// Market books for these ids, `per` at a time (Betfair limits each request's weight).
async function books(sb: Sb, ids: string[], priceData: string[], per: number) {
  const out = new Map<string, any>()
  for (let i = 0; i < ids.length; i += per) {
    const got = await api(sb, 'listMarketBook', {
      marketIds: ids.slice(i, i + per),
      priceProjection: { priceData, ...(priceData.includes('EX_BEST_OFFERS') ? { exBestOffersOverrides: { bestPricesDepth: 1 } } : {}) },
    })
    for (const b of got ?? []) out.set(b.marketId, b)
  }
  return out
}

// ---- 1. the race list

async function state(sb: Sb, key: string) {
  const { data } = await sb.from('horse_state').select('value').eq('key', key).maybeSingle()
  return data?.value ?? null
}
async function setState(sb: Sb, key: string, value: string) {
  await sb.from('horse_state').upsert({ key, value, updated_at: new Date().toISOString() })
}

// Saves Betfair's GB jumps races from now to the end of the UK day (and tomorrow's, if asked), with runners.
async function saveRaces(sb: Sb, now: number, withTomorrow: boolean) {
  const today = uk(now).day
  const windows = [[now - 2 * 3600000, ukAt(addDays(today, 1), '00:00')]]
  if (withTomorrow) windows.push([ukAt(addDays(today, 1), '00:00'), ukAt(addDays(today, 2), '00:00')])
  const markets: any[] = []
  for (const [from, to] of windows) {
    markets.push(...await api(sb, 'listMarketCatalogue', {
      filter: { eventTypeIds: [HORSE_RACING], marketCountries: ['GB'], marketTypeCodes: ['WIN', 'PLACE'], marketStartTime: { from: new Date(from).toISOString(), to: new Date(to).toISOString() } },
      marketProjection: ['EVENT', 'MARKET_START_TIME', 'MARKET_DESCRIPTION'],
      sort: 'FIRST_TO_START',
      maxResults: '200',
    }))
  }
  const type = (m: any) => m.description?.marketType
  const wins = markets.filter((m) => type(m) === 'WIN' && jumpsType(m.description?.raceType, m.marketName))
  // The win markets left out, by Betfair's race type, for the log (flat racing, mostly)
  const left: Record<string, number> = {}
  for (const m of markets) {
    if (type(m) !== 'WIN' || jumpsType(m.description?.raceType, m.marketName)) continue
    const k = String(m.description?.raceType ?? 'none')
    left[k] = (left[k] ?? 0) + 1
  }
  const places = markets.filter((m) => type(m) === 'PLACE')
  const stamp = new Date(now).toISOString()
  const races = wins.map((m) => {
    const plc = places.find((p) => p.event?.id === m.event?.id && p.marketStartTime === m.marketStartTime)
    return {
      race_id: m.marketId, day: uk(utcMs(m.marketStartTime)).day, off_at: m.marketStartTime,
      course: m.event?.venue ?? String(m.event?.name ?? '').replace(/\s+\d.*$/, ''),
      race_name: m.marketName ?? null, race_type: jumpsType(m.description?.raceType, m.marketName),
      bf_race_type: m.description?.raceType ?? null, handicap: isHandicap(m.marketName), distance: distanceOf(m.marketName),
      bf_event_id: m.event?.id ?? null, place_market_id: plc?.marketId ?? null, updated_at: stamp,
    }
  })
  // Runners, with what Betfair knows of each (cloth, draw, jockey, trainer, weight, rating, age, form)
  const runners: any[] = []
  const declared = new Map<string, number>()
  for (let i = 0; i < races.length; i += 40) {
    const ids = races.slice(i, i + 40).map((r) => r.race_id)
    const got = await api(sb, 'listMarketCatalogue', {
      filter: { marketIds: ids }, marketProjection: ['RUNNER_DESCRIPTION', 'RUNNER_METADATA'], maxResults: String(ids.length),
    })
    for (const m of got ?? []) {
      declared.set(m.marketId, (m.runners ?? []).length)
      for (const r of m.runners ?? []) {
        const md = r.metadata ?? {}
        const v = (k: string) => (md[k] && md[k] !== 'None' ? String(md[k]) : null)
        runners.push({
          race_id: m.marketId, selection_id: String(r.selectionId), horse: String(r.runnerName ?? '').trim(),
          cloth: num(v('CLOTH_NUMBER')), draw: num(v('STALL_DRAW')), jockey: v('JOCKEY_NAME'), trainer: v('TRAINER_NAME'),
          weight_lbs: num(v('WEIGHT_VALUE')), official_rating: num(v('OFFICIAL_RATING')), age: num(v('AGE')), form: v('FORM'),
          updated_at: stamp,
        })
      }
    }
  }
  const rows = races.map((r) => ({ ...r, declared: declared.get(r.race_id) ?? null }))
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from('horse_races').upsert(rows.slice(i, i + 200), { onConflict: 'race_id' })
    if (error) throw new Error('Saving races failed')
  }
  for (let i = 0; i < runners.length; i += 500) {
    const { error } = await sb.from('horse_runners').upsert(runners.slice(i, i + 500), { onConflict: 'race_id,selection_id' })
    if (error) throw new Error('Saving runners failed')
  }
  const out = Object.entries(left).sort().map(([k, n]) => `${k} ${n}`).join(', ')
  return `${rows.length} jumps races (${rows.filter((r) => r.day === today).length} today), ${runners.length} runners` +
    (out ? `; left out: ${out}` : '')
}

// Races from yesterday on: just what deciding what's due needs (read every minute, so kept small), or with
// bet365's details for the races a snapshot logs.
const RACE_COLS = 'race_id, day, off_at'
const FULL_COLS = 'race_id, day, off_at, course, place_market_id, mv_race_id, going, class, b365_distance, ew_places, ew_frac, ew_raw'
async function loadRaces(sb: Sb, now: number, ids: string[] | null = null) {
  let q = sb.from('horse_races').select(ids ? FULL_COLS : RACE_COLS).gte('day', addDays(uk(now).day, -1))
  if (ids) q = q.in('race_id', ids)
  const { data, error } = await q.order('off_at')
  if (error) throw new Error('Reading races failed')
  return (data ?? []) as any[]
}

// These races' runners.
async function loadRunners(sb: Sb, ids: string[]) {
  const runners: Runner[] = []
  for (let i = 0; i < ids.length; i += 100) {
    for (let from = 0; ; from += PAGE) {
      const { data: rs, error: e } = await sb.from('horse_runners').select('race_id, selection_id, horse, cloth')
        .in('race_id', ids.slice(i, i + 100)).order('race_id').order('selection_id').range(from, from + PAGE - 1)
      if (e) throw new Error('Reading runners failed')
      runners.push(...(rs ?? []) as Runner[])
      if ((rs ?? []).length < PAGE) break
    }
  }
  return runners
}

// ---- 2. snapshots

// MoviOdds requests so far today and this month (UTC days, as MoviOdds counts).
async function used(sb: Sb, now: number) {
  const d = new Date(now)
  const month = `${d.toISOString().slice(0, 8)}01`
  const { data, error } = await sb.from('horse_moviodds_days').select('utc_day, requests').gte('utc_day', month)
  if (error) throw new Error('Reading the request count failed')
  const today = d.toISOString().slice(0, 10)
  const rows = (data ?? []) as any[]
  return {
    today: rows.filter((r) => r.utc_day === today).reduce((a, r) => a + Number(r.requests), 0),
    month: rows.reduce((a, r) => a + Number(r.requests), 0),
  }
}

async function getBoard(site: string) {
  const key = env('MOVIODDS_API_KEY')
  const r = await fetch(MOVIODDS + (site ? `&site=${site}` : ''), {
    headers: { 'X-API-Key': key, Accept: 'application/json', 'User-Agent': 'horses/1.0' },
  })
  if (r.status === 400 && site) return { off: true, board: null } // bet365.com isn't on at MoviOdds just now
  if (!r.ok) throw new Error(`MoviOdds failed (${r.status})`)
  const j = await r.json()
  if (j?.enabled === false) throw new Error('MoviOdds racing is off')
  return { off: false, board: j }
}

// The price board (MoviOdds' default), and with `withTerms` bet365.com's too, for its each-way terms. Only the
// price board failing fails the snapshot.
async function boards(withTerms: boolean) {
  const prices = await getBoard('')
  let terms: any = null
  let note: string | null = null
  if (withTerms) {
    try {
      const got = await getBoard(TERMS_SITE)
      if (got.off) note = 'com off'
      else terms = got.board
    } catch {
      note = 'com failed'
    }
  }
  return { board: prices.board, terms, note, requests: withTerms ? 2 : 1 }
}

async function snapshot(sb: Sb, now: number, races: any[], log: string[]) {
  const { data: snapRows, error } = await sb.from('horse_snapshots').select('day, slot, t10, eve, ok, site, note')
    .gte('day', addDays(uk(now).day, -1))
  if (error) throw new Error('Reading snapshots failed')
  const snaps = (snapRows ?? []) as (Snap & { site: string; note: string | null })[]
  const plan = due(now, races, snaps)
  if (!isDue(plan)) return 'nothing due'
  const use = await used(sb, now)
  if (use.today >= DAY_MAX || use.month >= MONTH_MAX) {
    return `skipped: ${use.today} MoviOdds requests today and ${use.month} this month, at the cap`
  }
  const labels = planRaces(plan, races, now)
  const ids = [...labels.keys()]
  const ours = (await loadRaces(sb, now, ids)) as Race[]
  const runners = await loadRunners(sb, ids)
  const takenAt = new Date(now).toISOString()
  const base = { day: plan.day, taken_at: takenAt, slot: plan.slot, t10: plan.t10.length ? plan.t10 : null, eve: plan.eve }
  let got
  try {
    got = await boards(Boolean(plan.slot && TERMS_AT.has(plan.slot)))
  } catch (e) {
    await sb.from('horse_snapshots').insert({ ...base, ok: false, requests: 1, site: null, note: (e as Error).message })
    throw e
  }
  const all = (got.board?.races ?? []) as any[]
  const matched = matchBoard(all, ours)
  const terms = new Map([...(got.terms ? matchBoard(got.terms.races ?? [], ours) : new Map<string, any>())].filter(([, x]) => x?.each_way))
  // Betfair's prices: win and place markets. A failure leaves them empty; the bet365 prices still save.
  const placeIds = new Map<string, string | null>(ours.map((r: any) => [r.race_id, r.place_market_id ?? null]))
  let bf = new Map<string, any>()
  let bfNote = ''
  try {
    bf = await books(sb, [...ids, ...ids.map((id) => placeIds.get(id)).filter(Boolean) as string[]], ['EX_BEST_OFFERS'], 20)
  } catch {
    bfNote = '; Betfair prices failed'
  }
  const rows = priceRows(labels, ours, runners, matched, bf, placeIds, takenAt, PRICE_SITE, terms)
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from('horse_prices').upsert(rows.slice(i, i + 500), { onConflict: 'race_id,selection_id,label' })
    if (error) {
      await sb.from('horse_snapshots').insert({ ...base, ok: false, requests: got.requests, site: PRICE_SITE, note: 'saving prices failed' })
      throw new Error('Saving prices failed')
    }
  }
  // What the board says of each race (bet365's id, going, class, distance, each-way terms), when it changes.
  // bet365.com's terms, once seen, aren't replaced by the default board's.
  for (const r of ours as any[]) {
    const b = matched.get(r.race_id)
    if (!b) continue
    const t = terms.get(r.race_id)
    const keep = !t?.each_way && /^E\/W/.test(r.ew_raw ?? '')
    const ew = keep ? { places: r.ew_places ?? null, frac: r.ew_frac ?? null, raw: r.ew_raw } : eachWay(t?.each_way ? t : b)
    const info = { mv_race_id: String(b.race_id), going: b.going ?? null, class: b.class ?? null, b365_distance: b.distance ?? null, ew_places: ew.places, ew_frac: ew.frac, ew_raw: ew.raw }
    if (Object.entries(info).some(([k, v]) => (r[k] ?? null) !== v)) await sb.from('horse_races').update(info).eq('race_id', r.race_id)
  }
  const priced = rows.filter((r) => r.b365_win !== null).length
  const bfPriced = rows.filter((r) => r.bf_ltp !== null || r.bf_back !== null).length
  await sb.from('horse_snapshots').insert({
    ...base, ok: true, requests: got.requests, site: PRICE_SITE, note: got.note ?? (got.terms ? `bet365.com terms for ${terms.size} races` : null),
    races: ids.length, races_on_board: matched.size, rows: rows.length, b365_priced: priced, bf_priced: bfPriced,
  })
  const what = [plan.slot, plan.t10.length ? `T-10 x${plan.t10.length}` : '', plan.eve ? 'eve' : ''].filter(Boolean).join(' + ')
  const line = `snapshot ${what}: ${ids.length} races, ${matched.size} on the bet365 board` +
    (got.requests > 1 ? ` (bet365.com terms for ${terms.size}${got.note ? `, ${got.note}` : ''})` : '') + `, ${rows.length} rows, ` +
    `${priced} with a bet365 price, ${bfPriced} with a Betfair price${bfNote}; MoviOdds ${use.today + got.requests} today, ${use.month + got.requests} this month`
  log.push(line)
  return line
}

// ---- 3. Betfair's same-day results

async function saveResults(sb: Sb, now: number) {
  const { data, error } = await sb.from('horse_races').select('race_id, place_market_id')
    .is('bf_result_at', null).lte('off_at', new Date(now - 5 * 60000).toISOString()).gte('off_at', new Date(now - 36 * 3600000).toISOString())
  if (error) throw new Error('Reading races failed')
  const waiting = (data ?? []) as any[]
  if (!waiting.length) return 'no results due'
  const ids = waiting.flatMap((r) => [r.race_id, r.place_market_id].filter(Boolean))
  const bk = await books(sb, ids, ['SP_TRADED'], 20)
  const runners = await loadRunners(sb, waiting.filter((r) => bk.get(r.race_id)?.status === 'CLOSED').map((r) => r.race_id))
  const stamp = new Date(now).toISOString()
  const rows: any[] = []
  const finished: [string, Record<string, unknown>][] = []
  let done = 0
  for (const r of waiting) {
    const win = bk.get(r.race_id)
    const plc = r.place_market_id ? bk.get(r.place_market_id) : null
    if (win?.status !== 'CLOSED' || (plc && plc.status !== 'CLOSED')) continue
    const field = (win.runners ?? []).filter((x: any) => x.status !== 'REMOVED').length
    const won = (win.runners ?? []).some((x: any) => x.status === 'WINNER')
    for (const x of win.runners ?? []) {
      const id = String(x.selectionId)
      const p = (plc?.runners ?? []).find((y: any) => String(y.selectionId) === id)
      const sp = (v: unknown) => (num(v) !== null && Number(v) > 1 && Number(v) < 10000 ? Math.round(Number(v) * 100) / 100 : null)
      rows.push({
        race_id: r.race_id, selection_id: id, horse: runners.find((y) => y.race_id === r.race_id && y.selection_id === id)?.horse ?? null,
        nonrunner: x.status === 'REMOVED', bsp: sp(x.sp?.actualSP), bf_won: won ? x.status === 'WINNER' : null,
        place_bsp: sp(p?.sp?.actualSP), bf_placed: plc && won ? p?.status === 'WINNER' : null, bf_settled_at: stamp,
      })
    }
    finished.push([r.race_id, { bf_result_at: stamp, field_at_off: field, bf_places: num(plc?.numberOfWinners), result_note: won ? null : 'no winner on Betfair (abandoned or void)' }])
  }
  // The runners first, then each race marked done, so a failed save is tried again on the next check.
  for (let i = 0; i < rows.length; i += 500) {
    const { error: e } = await sb.from('horse_results').upsert(rows.slice(i, i + 500), { onConflict: 'race_id,selection_id' })
    if (e) throw new Error('Saving results failed')
  }
  for (const [id, patch] of finished) {
    const { error: e } = await sb.from('horse_races').update(patch).eq('race_id', id)
    if (e) throw new Error('Saving a result failed')
    done++
  }
  return `${waiting.length} races waiting for a result, ${done} in`
}

// ---- 4. Betfair's daily files

// The file dated the day after holds a day's races (dwbfpricesukwin15122026.csv: 14 Dec). Saved under the names
// horses/results.py reads, once both are out and hold rows for the day; asked for again until then.
async function saveFiles(sb: Sb, now: number) {
  const today = uk(now).day
  const { data, error } = await sb.from('horse_races').select('day').is('file_done_at', null)
    .gte('day', addDays(today, -FILES_DAYS)).lt('day', today)
  if (error) throw new Error('Reading races failed')
  const days = [...new Set(((data ?? []) as any[]).map((r) => String(r.day)))].sort()
  if (!days.length) return 'no day waiting for its files'
  let saved = 0, before = 0
  const notOut: string[] = []
  for (const day of days) {
    if (await state(sb, `bf_files_${day}`)) {
      before++
      continue
    }
    const [y, m, d] = addDays(day, 1).split('-')
    const [ry, rm, rd] = day.split('-')
    const files: [string, Uint8Array][] = []
    for (const kind of ['win', 'place']) {
      const r = await fetch(`${BF_FILES}${kind}${d}${m}${y}.csv`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      const text = new TextDecoder().decode(bytes)
      if (!r.ok || !/^\ufeff?event_id,/i.test(text) || !text.includes(`,${rd}-${rm}-${ry} `)) {
        notOut.push(r.ok ? 'no rows' : String(r.status))
        break
      }
      files.push([`betfair/dwbfpricesuk${kind}_${d}${m}${y}.csv`, bytes])
    }
    if (files.length < 2) continue
    for (const [path, bytes] of files) {
      const { error: e } = await sb.storage.from('horses').upload(path, bytes, { contentType: 'text/csv', upsert: true })
      if (e) throw new Error('Saving a Betfair file failed')
    }
    await setState(sb, `bf_files_${day}`, new Date(now).toISOString())
    saved++
  }
  return `${days.length} day${days.length === 1 ? '' : 's'} without the files read: ${saved} saved now, ${before} saved before` +
    (notOut.length ? `, ${notOut.length} not out yet (${[...new Set(notOut)].join(', ')})` : '')
}

// ---- the one-off check

async function check(sb: Sb, now: number) {
  const out: Record<string, unknown> = {}
  out.races_saved = await saveRaces(sb, now, true)
  const races = await loadRaces(sb, now)
  const runners = await loadRunners(sb, races.map((r) => r.race_id))
  const today = uk(now).day
  const full = await loadRaces(sb, now, races.map((r) => r.race_id))
  const todays = full.filter((r) => r.day === today) as Race[]
  const tomorrows = full.filter((r) => r.day === addDays(today, 1)) as Race[]
  const use = await used(sb, now)
  out.moviodds_used_by_horses = use
  let requests = 0
  const prices: Map<string, number | null>[] = [] // each site's bet365 price for each of today's runners
  for (const site of [TERMS_SITE, '']) {
    const name = site || 'com.au (default)'
    try {
      requests++
      const got = await getBoard(site)
      if (got.off) {
        out[name] = 'not available at MoviOdds just now'
        continue
      }
      const all = (got.board?.races ?? []) as any[]
      const seen = new Map<string, number | null>()
      for (const [raceId, b] of matchBoard(all, todays)) {
        for (const [sel, x] of matchRunners(b.runners ?? [], runners.filter((r) => r.race_id === raceId))) seen.set(sel, num(x.win_odds))
      }
      prices.push(seen)
      out[name] = {
        horse_races_on_board: all.length,
        today: coverage(all, todays, runners),
        tomorrow_races_on_board: matchBoard(all, tomorrows).size,
        tomorrow: tomorrows.length,
      }
    } catch (e) {
      out[name] = (e as Error).message
    }
  }
  if (prices.length === 2) {
    const both = [...prices[0]].filter(([sel, v]) => v !== null && (prices[1].get(sel) ?? null) !== null)
    out.com_vs_com_au = { runners_priced_on_both: both.length, same_price: both.filter(([sel, v]) => prices[1].get(sel) === v).length }
  }
  await sb.from('horse_snapshots').insert({ day: today, taken_at: new Date(now).toISOString(), slot: 'check', ok: true, requests, note: 'check' })
  const perDay = requestsForDay(today, todays)
  out.requests_for_today = { ...perDay, note: 'half hours from 08:01 to the last off, one 10 minutes before each off (shared when they fall together), and one at 20:00 for tomorrow' }
  out.moviodds_requests_this_check = requests
  return out
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('GH_CRON_SECRET')) return new Response('Not allowed', { status: 401 })
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const now = Date.now()
  const body = await req.json().catch(() => ({}))
  if (body?.check === true) {
    try {
      const out = await check(sb, now)
      console.log(`horses check: ${JSON.stringify(out)}`)
      return Response.json(out)
    } catch (e) {
      return Response.json({ failed: (e as Error).message }, { status: 500 })
    }
  }
  const out: Record<string, unknown> = {}
  const failed: string[] = []
  const log: string[] = []
  // Each part runs even if an earlier one failed. Errors are our own words only: logs may be visible.
  const part = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn()
    } catch (e) {
      out[name] = (e as Error).message
      failed.push(name)
    }
  }
  const ukNow = uk(now)
  await part('races', async () => {
    const last = await state(sb, 'races_saved_at')
    const tomorrow = ukNow.hhmm >= TOMORROW_FROM
    const lastDay = await state(sb, 'races_saved_tomorrow')
    if (last && now - Date.parse(last) < REFRESH_MIN * 60000 && !(tomorrow && lastDay !== ukNow.day)) return 'saved recently'
    await setState(sb, 'races_saved_at', new Date(now).toISOString()) // first, so a failing Betfair isn't asked every minute
    const line = await saveRaces(sb, now, tomorrow)
    if (tomorrow) await setState(sb, 'races_saved_tomorrow', ukNow.day)
    log.push(`races: ${line}`)
    return line
  })
  let races: any[] = []
  await part('load', async () => {
    races = await loadRaces(sb, now)
    return `${races.length} races`
  })
  if (!failed.includes('load')) await part('snapshot', () => snapshot(sb, now, races, log))
  if (new Date(now).getUTCMinutes() % RESULTS_EVERY_MIN === 2) await part('results', () => saveResults(sb, now))
  if (ukNow.hhmm >= FILES_FROM && new Date(now).getUTCMinutes() % FILES_EVERY_MIN === 8) {
    await part('files', async () => {
      const line = await saveFiles(sb, now)
      if (/[1-9]\d* saved now|not out/.test(line)) log.push(`files: ${line}`)
      return line
    })
  }
  for (const line of log) console.log(line)
  if (failed.length || log.length) console.log(`horses: ${JSON.stringify(out)}`)
  return Response.json(out, { status: failed.length ? 500 : 200 })
})
