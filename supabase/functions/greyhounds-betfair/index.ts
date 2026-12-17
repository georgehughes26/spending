// greyhounds-betfair: the only part that talks to Betfair and MoviOdds. Runs from a Supabase server in
// London (Betfair blocks GitHub's US servers). Started every 5 minutes by the timer in
// supabase/greyhounds_timer.sql. Each run:
//   1. saves the Betfair list of UK greyhound races and runners (today and early tomorrow)
//   2. saves same-day results: winner(s) and every runner's Betfair Starting Price (when Betfair gives it)
//   3. bet365 prices from MoviOdds: from 08:00 UK, on the first run of each quarter hour (MoviOdds updates
//      every 15 minutes), for each of today's bets and each of the model's other picks (gh_races) that hasn't
//      started and has no price yet. The first price seen is kept and never changed (gh_bet365). A bet's race
//      that comes on the board with no runners gets its own card instead (at most 3 a check), once bet365 has
//      priced another race at that meeting. Only the bets get cards, so the picks cost no extra requests.
//   4. bet365's same-day results from MoviOdds, on the same checks, for every one of today's races on the
//      page (not just the bets): while one has started without a final bet365 result or an official one, for
//      up to an hour after the day's last race. The placings (usually 1st and 2nd, with SPs), the favourite and,
//      when a bet's dog wasn't placed or was placed below 1st with no SP, its own final price, replace the race's
//      rows when they change (gh_bet365_results), so every bet gets an SP the same day, won or lost.
//   5. the bet365 log (bet365_log.ts): every UK and Irish runner's price from each of those boards, a row
//      whenever it changes, and every runner's result, to gh_bet365_ticks. For that, the board is asked for on
//      every one of those checks until an hour after the day's last race (Irish ones included), whether or not
//      a bet still needs a price: about 60 requests a day.
// Secrets (Edge Functions > Secrets): BETFAIR_APP_KEY, BETFAIR_USERNAME, BETFAIR_PASSWORD, GH_CRON_SECRET,
// MOVIODDS_API_KEY. Logs show counts only: no dogs, prices or keys.
// Betfair's projected SP isn't checked any more (Dec 2026): the delayed app key never returns one.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { logBoard, norm, utcMs } from './bet365_log.ts'

const API = 'https://api.betfair.com/exchange/betting/rest/v1.0/'
const LOGIN = 'https://identitysso.betfair.com/api/login'
const GREYHOUNDS = '4339'
const MOVIODDS = 'https://moviodds.com/racing?code=greyhound'
const MOVIODDS_CARD = 'https://moviodds.com/racing/race?id=' // one race's card
const CARDS_MAX = 3 // race cards asked for at most, each check (MoviOdds' free plan: 5,000 requests a month)
const BET365_FROM = '08:00' // UK time: the morning's picks are in by then, and the log starts with them (09:00 until 18 Dec 2026)
const MATCH_MS = 3 * 60 * 1000 // a MoviOdds race matches one of ours if it starts within 3 minutes of it
const RESULTS_FOR_MIN = 60 // bet365 results are looked for until this long after the day's last race
const RESULTS_KEEP_DAYS = 3 // gh_bet365_results rows older than this are removed (the job copies them the same day)
const LOG_FOR_MIN = 60 // the board is logged on every check until this long after the day's last race
const PAGE = 1000 // Supabase sends at most this many rows a request

const env = (k: string) => {
  const v = Deno.env.get(k)
  if (!v) throw new Error(`Missing secret ${k}`)
  return v
}

type Sb = ReturnType<typeof createClient>

async function login(): Promise<string> {
  const r = await fetch(LOGIN, {
    method: 'POST',
    headers: { 'X-Application': env('BETFAIR_APP_KEY'), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: env('BETFAIR_USERNAME'), password: env('BETFAIR_PASSWORD') }),
  })
  const j = await r.json()
  if (j.status !== 'SUCCESS') throw new Error(`Betfair login failed: ${j.error}`)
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
  const r = await fetch(API + method + '/', {
    method: 'POST',
    headers: { 'X-Application': env('BETFAIR_APP_KEY'), 'X-Authentication': TOKEN, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(params),
  })
  const j = await r.json()
  if (!r.ok || j?.faultcode || j?.detail) {
    const code = JSON.stringify(j).match(/INVALID_SESSION_INFORMATION|NO_SESSION/)
    if (code && !retried) {
      TOKEN = await session(sb, true)
      return api(sb, method, params, true)
    }
    throw new Error(`Betfair ${method} failed (${r.status})`)
  }
  return j
}

function parseMarket(m: any) {
  const ev = m.event ?? {}
  const name: string = m.marketName ?? ''
  const dist = name.match(/(\d{3,4})m/)
  const grade = name.match(/^\s*([A-Z]{1,2}\d{0,2}|OR\d?)\b/)
  const runners = (m.runners ?? []).flatMap((r: any) => {
    const t = (r.runnerName ?? '').match(/^\s*(\d)\.\s*(.+)$/)
    if (!t || /vacant/i.test(r.runnerName)) return []
    return [{ trap: Number(t[1]), name: t[2].trim(), selection_id: String(r.selectionId) }]
  })
  return {
    market_id: m.marketId,
    track: ev.venue ?? String(ev.name ?? '').replace(/\s*\(.*|\s+\d.*$/, ''),
    race_dt: m.marketStartTime,
    name,
    distance: dist ? Number(dist[1]) : null,
    grade: grade ? grade[1] : null,
    runners: runners.sort((a: any, b: any) => a.trap - b.trap),
    updated_at: new Date().toISOString(),
  }
}

async function saveMarkets(sb: Sb) {
  const from = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  const to = new Date(Date.now() + 30 * 3600 * 1000).toISOString()
  const markets = await api(sb, 'listMarketCatalogue', {
    filter: { eventTypeIds: [GREYHOUNDS], marketCountries: ['GB'], marketTypeCodes: ['WIN'], marketStartTime: { from, to } },
    marketProjection: ['EVENT', 'MARKET_START_TIME', 'RUNNER_DESCRIPTION'],
    sort: 'FIRST_TO_START',
    maxResults: '1000',
  })
  const rows = markets.map(parseMarket)
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from('gh_bf_markets').upsert(rows.slice(i, i + 200))
    if (error) throw new Error('Saving races failed')
  }
  return rows.length
}

async function saveResults(sb: Sb) {
  const now = new Date()
  const since = new Date(now.getTime() - 36 * 3600 * 1000).toISOString()
  const { data: started } = await sb.from('gh_bf_markets').select('market_id').lte('race_dt', now.toISOString()).gte('race_dt', since)
  if (!started?.length) return 0
  const ids = started.map((m: any) => m.market_id)
  const { data: done } = await sb.from('gh_bf_results').select('market_id').in('market_id', ids)
  const doneSet = new Set((done ?? []).map((d: any) => d.market_id))
  const need = ids.filter((id: string) => !doneSet.has(id))
  let saved = 0
  for (let i = 0; i < need.length; i += 25) {
    const books = await api(sb, 'listMarketBook', { marketIds: need.slice(i, i + 25), priceProjection: { priceData: ['SP_TRADED'] } })
    const rows = []
    for (const b of books) {
      if (b.status !== 'CLOSED') continue
      const winners = (b.runners ?? []).filter((r: any) => r.status === 'WINNER').map((r: any) => String(r.selectionId))
      if (!winners.length) continue
      const bsp: Record<string, number> = {}
      for (const r of b.runners ?? []) {
        const v = r?.sp?.actualSP
        if (typeof v === 'number' && v > 1 && v < 10000) bsp[String(r.selectionId)] = Math.round(v * 100) / 100
      }
      rows.push({ market_id: b.marketId, winners, bsp, settled_at: now.toISOString() })
    }
    if (rows.length) {
      const { error } = await sb.from('gh_bf_results').upsert(rows)
      if (error) throw new Error('Saving results failed')
      saved += rows.length
    }
  }
  return saved
}

// UK date and time now: { day: '2026-12-10', hhmm: '09:01', minute: 1 }
function ukNow(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hhmm: `${p.hour}:${p.minute}`, minute: Number(p.minute) }
}

// Where a race is run, for comparing Betfair's, Racing Post's and MoviOdds' names: 'The Valley' and
// 'Valley EVE' -> 'valley'. Two places are the same when one starts with the other's first 6 letters.
const place = (s: string) => norm((s ?? '').replace(/\bEVE\b/gi, '')).replace(/^the/, '')
const samePlace = (a: string, b: string) => {
  const x = place(a)
  const y = place(b)
  return x.length >= 3 && y.length >= 3 && (x.startsWith(y.slice(0, 6)) || y.startsWith(x.slice(0, 6)))
}

// When today's last race (UK) starts: the latest of Betfair's races and ours.
function lastRaceMs(markets: any[], ours: any[], day: string, now: Date) {
  const times = [...markets, ...ours].map((x: any) => x.race_dt).filter(Boolean).map(utcMs)
    .filter((t: number) => Number.isFinite(t) && ukNow(new Date(t)).day === day)
  return times.length ? Math.max(...times) : now.getTime()
}

// Today's races for bet365's same-day results: every live race on the page, so the Picks view gets each
// winner's SP the same day, and each bet's race (the same races). For each, the dogs it can be matched on,
// as 'trap|name': the model's and Racing Post's picks and the bet's dog.
async function todaysRaces(sb: Sb, day: string, bets: any[]) {
  const { data, error } = await sb.from('gh_races')
    .select('race_id, race_dt, track, model_trap, model_pick, rp_trap, rp_pick, result_source').eq('kind', 'live').eq('day', day)
  if (error) throw new Error('Reading races failed')
  const ours = new Map<string, any>()
  const race = (x: any) => {
    if (!ours.has(x.race_id)) ours.set(x.race_id, { race_id: x.race_id, race_dt: x.race_dt, track: x.track ?? '', official: false, dogs: new Set<string>(), pick: null })
    return ours.get(x.race_id)
  }
  const dog = (o: any, trap: unknown, name: string) => {
    if (trap !== null && trap !== undefined && norm(name)) o.dogs.add(`${Number(trap)}|${norm(name)}`)
  }
  for (const r of data ?? []) {
    const o = race(r)
    o.official ||= r.result_source === 'official'
    // the model's pick, for its first bet365 price
    if (r.model_trap !== null && r.model_trap !== undefined && norm(r.model_pick ?? '')) o.pick = { trap: Number(r.model_trap), dog: r.model_pick }
    dog(o, r.model_trap, r.model_pick)
    dog(o, r.rp_trap, r.rp_pick)
  }
  for (const b of bets) {
    const o = race(b)
    o.official ||= b.result === 'official'
    dog(o, b.trap, b.dog)
  }
  return [...ours.values()]
}

// Adds every Betfair runner to the dogs a race can be matched on: from its own market (a race_id of 'bf' and
// the market id), else Betfair's race at the same place and minute.
function addBetfairDogs(ours: any[], markets: any[]) {
  const byId = new Map(markets.map((m: any) => [m.market_id, m]))
  for (const o of ours) {
    const m = o.race_id.startsWith('bf') ? byId.get(o.race_id.slice(2))
      : markets.find((m: any) => Math.abs(utcMs(m.race_dt) - utcMs(o.race_dt)) < 60 * 1000 && samePlace(m.track, o.track))
    for (const r of m?.runners ?? []) if (norm(r.name)) o.dogs.add(`${Number(r.trap)}|${norm(r.name)}`)
  }
}

// Which resulted board race is each of ours: one starting within 3 minutes with one of our dogs in its trap
// (in its runners or its placings), or failing that, a UK/Irish race at the same place. A race of ours that
// more than one board race could be, or that two board races claim, waits for the next check.
function matchResults(all: any[], ours: any[]) {
  const claims = new Map<string, any[]>()
  for (const race of all) {
    if (!(race.status === 'result_interim' || race.status === 'result_final') || !race.result?.placings?.length || !race.jump_utc) continue
    const t = utcMs(race.jump_utc)
    const near = ours.filter((o: any) => Math.abs(utcMs(o.race_dt) - t) <= MATCH_MS)
    if (!near.length) continue
    const dogs = new Set([...(race.runners ?? []), ...race.result.placings].map((x: any) => `${Number(x.number)}|${norm(x.name)}`))
    const byDog = near.filter((o: any) => [...o.dogs].some((d) => dogs.has(d)))
    const byPlace = race.region === '101' ? near.filter((o: any) => samePlace(o.track, race.course ?? '')) : []
    const hit = byDog.length ? byDog : byPlace
    if (hit.length !== 1) continue
    claims.set(hit[0].race_id, [...(claims.get(hit[0].race_id) ?? []), race])
  }
  return [...claims].filter(([, races]) => races.length === 1).map(([id, races]) => [id, races[0]] as [string, any])
}

// Each matched race's placings (usually 1st and 2nd, with SPs) replace its rows when they've changed: upserted
// first, then any trap no longer placed removed, so a failed write never leaves a race with none. Returns how
// many races were saved. The favourite (fav = 1) is the dog bet365 marks in the race's runners, which covers
// one that wasn't placed (saved with no position), or failing that, the placing it marks. None marked: no
// favourite, and the page leaves it unscored. A bet's dog that wasn't placed (saved with no position), or was
// placed below 1st with no SP, gets its final price from the runners as its SP, so a losing bet shows one on the
// day. A winner's SP only ever comes from its placing.
async function saveBet365Results(sb: Sb, matches: [string, any][], held: any[], bets: any[], now: Date) {
  const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  const same = (x: any) => [x.trap, x.pos, x.name ?? '', x.sp_frac ?? '', num(x.sp), Number(x.fav ?? 0), x.status ?? '', x.resulted_at ?? ''].join('|')
  const write: any[] = []
  const gone: [string, number[]][] = []
  const dogName = (name: unknown) => String(name ?? '').replace(/^Trap \d+ \((.*)\)$/, '$1')
  for (const [raceId, race] of matches) {
    const marked = (race.runners ?? []).filter((x: any) => x.favourite && !x.scratched && num(x.number) !== null)
    const favs = new Set(marked.length ? marked.map((x: any) => num(x.number))
      : race.result.placings.filter((p: any) => p.favourite).map((p: any) => num(p.number)))
    const rows = new Map<number, any>()
    const base = { race_id: raceId, status: race.status, resulted_at: race.result.resulted_at ?? '' }
    for (const p of race.result.placings) {
      const trap = num(p.number)
      if (trap === null || rows.has(trap)) continue
      rows.set(trap, { ...base, trap, pos: num(p.position), name: dogName(p.name), sp_frac: p.sp_frac ?? '', sp: num(p.sp_odds), fav: favs.has(trap) ? 1 : 0 })
    }
    if (!rows.size) continue
    // A bet's dog that wasn't placed, or was placed below 1st with no SP (bet365 adds a 3rd without one): its
    // final price as its SP, keeping its position. Never a winner's: Best Odds Guaranteed only pays on a real SP.
    for (const b of bets) {
      const trap = Number(b.trap)
      const placed = rows.get(trap)
      if (b.race_id !== raceId || (placed && (placed.pos === 1 || placed.sp !== null || placed.sp_frac))) continue
      const x = (race.runners ?? []).find((y: any) => Number(y.number) === trap && norm(y.name) === norm(b.dog))
      const sp = num(x?.win_odds)
      if (!x || x.scratched || sp === null || sp <= 1) continue
      rows.set(trap, { ...base, trap, pos: placed?.pos ?? null, name: placed?.name || dogName(x.name), sp_frac: x.win_frac ?? '', sp, fav: favs.has(trap) ? 1 : 0 })
    }
    for (const x of marked) {
      const trap = num(x.number) as number
      if (!rows.has(trap)) rows.set(trap, { ...base, trap, pos: null, name: dogName(x.name), sp_frac: '', sp: null, fav: 1 })
    }
    const before = held.filter((h: any) => h.race_id === raceId)
    if (before.map(same).sort().join('\n') === [...rows.values()].map(same).sort().join('\n')) continue
    write.push(...[...rows.values()].map((x) => ({ ...x, saved_at: now.toISOString() })))
    const old = before.map((h: any) => Number(h.trap)).filter((t: number) => !rows.has(t))
    if (old.length) gone.push([raceId, old])
  }
  for (let i = 0; i < write.length; i += 500) {
    const { error } = await sb.from('gh_bet365_results').upsert(write.slice(i, i + 500), { onConflict: 'race_id,trap' })
    if (error) throw new Error('Saving bet365 results failed')
  }
  for (const [raceId, traps] of gone) {
    const { error } = await sb.from('gh_bet365_results').delete().eq('race_id', raceId).in('trap', traps)
    if (error) throw new Error('Removing old bet365 results failed')
  }
  return new Set(write.map((x) => x.race_id)).size
}

// When the last race on the board logged today starts (Irish ones too, which Betfair's UK list doesn't have), or
// null. A failure only loses this, so it can't stop the bets' prices.
async function lastLoggedMs(sb: Sb, day: string) {
  const { data, error } = await sb.from('gh_bet365_ticks').select('jump_at').eq('day', day).not('jump_at', 'is', null)
    .order('jump_at', { ascending: false }).limit(1)
  return error || !data?.length ? null : utcMs(data[0].jump_at)
}

// `forLog` is filled with the board and what the bet365 log needs, once the board has been asked for.
async function saveBet365(sb: Sb, log: string[], forLog: any) {
  const key = Deno.env.get('MOVIODDS_API_KEY')
  if (!key) return 'no MOVIODDS_API_KEY secret'
  const now = new Date()
  const uk = ukNow(now)
  if (uk.hhmm < BET365_FROM) return `before ${BET365_FROM}`
  if (uk.minute % 15 >= 5) return 'not the first run of this quarter hour'
  await sb.from('gh_bet365_results').delete().lt('saved_at', new Date(now.getTime() - RESULTS_KEEP_DAYS * 86400 * 1000).toISOString())
  const { data: betRows, error } = await sb.from('gh_bets').select('race_id, race_dt, track, trap, dog, result').eq('day', uk.day)
  if (error) throw new Error('Reading bets failed')
  const bets = betRows ?? []
  // No races of ours yet (before the morning's picks) still gets the board, for the log.
  const ours = await todaysRaces(sb, uk.day, bets)
  const ids = (list: any[]) => list.map((b: any) => b.race_id)

  // Prices: bets and the model's other picks still to run that have none yet. `need` is the bets among them,
  // the only ones a race card is asked for.
  const toCome = bets.filter((b: any) => utcMs(b.race_dt) > now.getTime())
  const picks = ours.filter((o: any) => o.pick && utcMs(o.race_dt) > now.getTime())
    .map((o: any) => ({ race_id: o.race_id, race_dt: o.race_dt, track: o.track, trap: o.pick.trap, dog: o.pick.dog }))
  const at = (b: any) => `${b.race_id} ${Number(b.trap)}`
  const wanted = new Map<string, any>()
  for (const b of [...toCome, ...picks]) if (!wanted.has(at(b))) wanted.set(at(b), b)
  const wantedIds = [...new Set([...wanted.values()].map((b: any) => b.race_id))]
  const got = new Set<string>()
  for (let i = 0; i < wantedIds.length; i += 100) {
    // A failed read only means asking again for prices already held: the first one saved is kept anyway.
    const { data: have } = await sb.from('gh_bet365').select('race_id, trap').in('race_id', wantedIds.slice(i, i + 100))
    for (const h of have ?? []) got.add(at(h))
  }
  const priceNeed = [...wanted.values()].filter((b: any) => !got.has(at(b)))
  const need = toCome.filter((b: any) => !got.has(at(b)))

  // Results: today's races that have started with no official result and no final bet365 result yet, until
  // an hour after the day's last race.
  const started = ours.filter((o: any) => utcMs(o.race_dt) <= now.getTime() && !o.official)
  const held: any[] = []
  for (let i = 0; i < started.length; i += 100) {
    const { data, error } = await sb.from('gh_bet365_results').select('race_id, trap, pos, name, sp_frac, sp, fav, status, resulted_at')
      .in('race_id', ids(started.slice(i, i + 100)))
    if (error) throw new Error('Reading bet365 results failed')
    held.push(...(data ?? []))
  }
  const final = new Set(held.filter((h: any) => h.status === 'result_final').map((h: any) => h.race_id))
  let resNeed = started.filter((o: any) => !final.has(o.race_id))
  let tooLate = false
  const { data: marketRows, error: marketError } = await sb.from('gh_bf_markets').select('market_id, track, race_dt, runners')
    .gte('race_dt', new Date(now.getTime() - 86400 * 1000).toISOString())
    .lte('race_dt', new Date(now.getTime() + 86400 * 1000).toISOString())
  // Needed for the results, as before. For the log alone, it carries on without (and so asks for the board).
  if (marketError && resNeed.length) throw new Error('Reading races failed')
  const markets = marketError ? [] : marketRows ?? []
  const lastRace = lastRaceMs(markets, ours, uk.day, now)
  if (resNeed.length) {
    if (now.getTime() > lastRace + RESULTS_FOR_MIN * 60 * 1000) {
      resNeed = []
      tooLate = true
    } else {
      addBetfairDogs(resNeed, markets)
    }
  }
  // The log takes every board until an hour after the day's last race: the latest of Betfair's, ours and the
  // board's own from earlier checks. With none known yet, it asks.
  const logUntil = Math.max(lastRace, (await lastLoggedMs(sb, uk.day)) ?? 0) + LOG_FOR_MIN * 60 * 1000
  const logging = now.getTime() <= logUntil
  if (!priceNeed.length && !resNeed.length && !logging) {
    return tooLate ? 'every pick has a price; results and the log stopped an hour after the last race' : 'every pick has a price, every result is in and the log has stopped for the day'
  }

  const headers = { 'X-API-Key': key, Accept: 'application/json', 'User-Agent': 'greyhounds/1.0' }
  const r = await fetch(MOVIODDS, { headers })
  if (!r.ok) throw new Error(`MoviOdds failed (${r.status})`)
  const board = await r.json()
  Object.assign(forLog, { board, ours, markets, day: uk.day, now })
  const all = board?.races ?? []
  const ymd = uk.day.replaceAll('-', '')
  const ukIre = all.filter((x: any) => x.region === '101' && (x.date ?? '') === ymd)
  const priced = ukIre.filter((x: any) => (x.runners ?? []).some((y: any) => y.win_odds))
  const open = all.filter((x: any) => x.jump_utc && (x.status === 'open' || x.status === 'suspended'))

  // Some races come on the board with no runners at all (Kinsley 13:11 on 10 Dec, with the races either side
  // priced). For a race one of our bets is in, ask for that race's own card instead: at most CARDS_MAX requests
  // a check, and only at a meeting where bet365 has priced another race. As moviodds.py on the Mac.
  let cards = 0
  const pricedCourses = new Set(priced.map((x: any) => x.course ?? null))
  for (const b of need) {
    const t0 = Date.parse(b.race_dt)
    const track = place(b.track)
    for (const race of open) {
      if (race.runners?.length || cards >= CARDS_MAX || !race.race_id || !pricedCourses.has(race.course ?? null)) continue
      if (Math.abs(utcMs(race.jump_utc) - t0) > MATCH_MS) continue
      const course = place(race.course ?? '')
      if (track && course && !(course.startsWith(track.slice(0, 6)) || track.startsWith(course.slice(0, 6)))) continue
      cards++ // counted when asked for, so a failing card can't run up requests
      try {
        const c = await fetch(MOVIODDS_CARD + encodeURIComponent(race.race_id), { headers })
        if (!c.ok) continue
        const j = await c.json()
        const card = j?.race || j?.races?.[0] || j
        if (Array.isArray(card?.runners) && card.runners.length) race.runners = card.runners
      } catch {
        // no card this time: the bet waits for the next check
      }
    }
  }

  const rows = []
  for (const b of priceNeed) {
    const t0 = utcMs(b.race_dt)
    for (const race of open) {
      if (Math.abs(utcMs(race.jump_utc) - t0) > MATCH_MS) continue
      const hit = (race.runners ?? []).find((x: any) => Number(x.number) === Number(b.trap) && norm(x.name) === norm(b.dog))
      if (!hit) continue
      const price = Number(hit.win_odds)
      if (hit.win_odds && !hit.scratched && price > 1) {
        rows.push({ race_id: b.race_id, trap: Number(b.trap), price, frac: hit.win_frac ?? '', seen_at: now.toISOString() })
      }
      break
    }
  }
  if (rows.length) {
    // ignoreDuplicates: the first price seen is kept
    const { error } = await sb.from('gh_bet365').upsert(rows, { onConflict: 'race_id,trap', ignoreDuplicates: true })
    if (error) throw new Error('Saving bet365 prices failed')
  }
  const matches = matchResults(all, resNeed)
  const saved = await saveBet365Results(sb, matches, held, bets, now)
  const line = `${priced.length} of ${ukIre.length} UK/IRE races priced; ${priceNeed.length} picks needed a price (${need.length} of them bets), ${rows.length} found` +
    (cards ? ` (${cards} race card${cards === 1 ? '' : 's'} asked for)` : '') +
    `; ${resNeed.length} races needed a result, ${matches.length} found, ${saved} new or changed`
  log.push(`MoviOdds: ${line}`)
  return line
}

// The bet365 log for the board saveBet365 got (bet365_log.ts). Its own step, so a failure here can't stop the
// bets' prices or results.
async function saveLog(sb: Sb, forLog: any, log: string[]) {
  if (!forLog.board) return 'no board this check'
  addBetfairDogs(forLog.ours, forLog.markets)
  const last: any[] = [] // the last row saved today for each runner
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from('gh_bet365_ticks_last')
      .select('mv_race_id, kind, trap, dog, course, jump_at, race_no, race_status, win_frac, win_odds, price_ts, scratched, suspended, fav, pos, sp_frac, sp_odds')
      .eq('day', forLog.day).order('mv_race_id').order('kind').order('trap').order('dog').range(from, from + PAGE - 1)
    if (error) throw new Error('Reading the bet365 log failed')
    last.push(...(data ?? []))
    if ((data ?? []).length < PAGE) break
  }
  const r = logBoard(forLog.board, forLog.ours, last, forLog.day, forLog.now.toISOString(), MATCH_MS)
  for (let i = 0; i < r.rows.length; i += 500) {
    const { error } = await sb.from('gh_bet365_ticks')
      .upsert(r.rows.slice(i, i + 500), { onConflict: 'day,mv_race_id,kind,trap,dog,check_at', ignoreDuplicates: true })
    if (error) throw new Error('Saving the bet365 log failed')
  }
  const line = `${r.races} races on the board, ${r.priced} runners priced, ${r.changes} price changes saved, ${r.results} results saved`
  log.push(`bet365 log: ${line}`)
  return line
}

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('GH_CRON_SECRET')) return new Response('Not allowed', { status: 401 })
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const out: Record<string, unknown> = {}
  const failed: string[] = []
  const log: string[] = []
  // Each part runs even if an earlier one failed. Errors are our own words only, never Betfair's,
  // MoviOdds' or the database's: logs may be visible.
  const part = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn()
    } catch (e) {
      out[name] = (e as Error).message
      failed.push(name)
    }
  }
  await part('login', async () => {
    TOKEN = await session(sb)
    return 'ok'
  })
  if (!failed.length) {
    await part('races', () => saveMarkets(sb))
    await part('results', () => saveResults(sb))
  }
  const forLog: any = {}
  await part('bet365', () => saveBet365(sb, log, forLog))
  await part('bet365_log', () => saveLog(sb, forLog, log))
  for (const line of log) console.log(line)
  console.log(`greyhounds-betfair: ${JSON.stringify(out)}`)
  return Response.json(out, { status: failed.length ? 500 : 200 })
})
