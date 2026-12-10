// greyhounds-betfair: the only part that talks to Betfair and MoviOdds. Runs from a Supabase server in
// London (Betfair blocks GitHub's US servers). Started every 5 minutes by the timer in
// supabase/greyhounds_timer.sql. Each run:
//   1. saves the Betfair list of UK greyhound races and runners (today and early tomorrow)
//   2. saves same-day results: winner(s) and every runner's Betfair Starting Price (when Betfair gives it)
//   3. saves Betfair's projected SP (near price) for races starting in the next 10 minutes, or past their
//      start time but not settled. One row per runner, replaced each run while the market is open, so the
//      last one before the off is kept (gh_bf_sp).
//   4. bet365 prices from MoviOdds: from 09:00 UK, on the first run of each quarter hour (MoviOdds updates
//      every 15 minutes), and only while one of today's bets that hasn't started has no price. The first
//      price seen is kept and never changed (gh_bet365). A race that comes on the board with no runners
//      gets its own card instead (at most 3 a check), once bet365 has priced another race at that meeting.
// Secrets (Edge Functions > Secrets): BETFAIR_APP_KEY, BETFAIR_USERNAME, BETFAIR_PASSWORD, GH_CRON_SECRET,
// MOVIODDS_API_KEY. Logs show counts only: no dogs, prices or keys.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const API = 'https://api.betfair.com/exchange/betting/rest/v1.0/'
const LOGIN = 'https://identitysso.betfair.com/api/login'
const GREYHOUNDS = '4339'
const SP_AHEAD_MIN = 10 // projected SP for races starting this soon...
const SP_LATE_MIN = 30 // ...or started up to this long ago but not settled (races often go off late)
const SP_KEEP_DAYS = 3 // gh_bf_sp rows older than this are removed (the job copies them the same day)
const MOVIODDS = 'https://moviodds.com/racing?code=greyhound'
const MOVIODDS_CARD = 'https://moviodds.com/racing/race?id=' // one race's card
const CARDS_MAX = 3 // race cards asked for at most, each check (MoviOdds' free plan: 5,000 requests a month)
const BET365_FROM = '09:00' // bet365's greyhound prices aren't up before this (UK time)
const MATCH_MS = 3 * 60 * 1000 // a MoviOdds race matches a bet if it starts within 3 minutes of it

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

// Projected Betfair SP: the near price, saved only while the market is open and not in play (before the off).
async function saveProjectedSp(sb: Sb) {
  const now = Date.now()
  const from = new Date(now - SP_LATE_MIN * 60 * 1000).toISOString()
  const to = new Date(now + SP_AHEAD_MIN * 60 * 1000).toISOString()
  const { data: markets, error } = await sb.from('gh_bf_markets').select('market_id').gte('race_dt', from).lte('race_dt', to)
  if (error) throw new Error('Reading races failed')
  await sb.from('gh_bf_sp').delete().lt('at', new Date(now - SP_KEEP_DAYS * 86400 * 1000).toISOString())
  if (!markets?.length) return 0
  const ids = markets.map((m: any) => m.market_id)
  const { data: done } = await sb.from('gh_bf_results').select('market_id').in('market_id', ids)
  const doneSet = new Set((done ?? []).map((d: any) => d.market_id))
  const need = ids.filter((id: string) => !doneSet.has(id))
  const at = new Date().toISOString()
  let saved = 0
  for (let i = 0; i < need.length; i += 20) {
    const books = await api(sb, 'listMarketBook', { marketIds: need.slice(i, i + 20), priceProjection: { priceData: ['SP_AVAILABLE'] } })
    const rows = []
    for (const b of books) {
      if (b.status !== 'OPEN' || b.inplay) continue
      for (const r of b.runners ?? []) {
        const near = r?.sp?.nearPrice
        if (r.status !== 'ACTIVE' || typeof near !== 'number' || !Number.isFinite(near) || near <= 1) continue
        rows.push({ market_id: b.marketId, selection_id: String(r.selectionId), near: Math.round(near * 100) / 100, at })
      }
    }
    if (rows.length) {
      const { error } = await sb.from('gh_bf_sp').upsert(rows, { onConflict: 'market_id,selection_id' })
      if (error) throw new Error('Saving projected SPs failed')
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

// As moviodds.py: 'Trap 3 (Swift Dog)' or 'Swift Dog' -> 'swiftdog'
const norm = (name: string) => (name ?? '').trim().replace(/^trap\s*\d+\s*\(|\)$/gi, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const utcMs = (t: string) => Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(t) ? t : t + 'Z')

async function saveBet365(sb: Sb, log: string[]) {
  const key = Deno.env.get('MOVIODDS_API_KEY')
  if (!key) return 'no MOVIODDS_API_KEY secret'
  const now = new Date()
  const uk = ukNow(now)
  if (uk.hhmm < BET365_FROM) return 'before 09:00'
  if (uk.minute % 15 >= 5) return 'not the first run of this quarter hour'
  const { data: bets, error } = await sb.from('gh_bets').select('race_id, race_dt, track, trap, dog')
    .eq('day', uk.day).gt('race_dt', now.toISOString())
  if (error) throw new Error('Reading bets failed')
  if (!bets?.length) return 'no bets to come'
  const { data: have } = await sb.from('gh_bet365').select('race_id, trap').in('race_id', bets.map((b: any) => b.race_id))
  const got = new Set((have ?? []).map((h: any) => `${h.race_id} ${h.trap}`))
  const need = bets.filter((b: any) => !got.has(`${b.race_id} ${b.trap}`))
  if (!need.length) return 'every bet has a price'

  const headers = { 'X-API-Key': key, Accept: 'application/json', 'User-Agent': 'greyhounds/1.0' }
  const r = await fetch(MOVIODDS, { headers })
  if (!r.ok) throw new Error(`MoviOdds failed (${r.status})`)
  const board = await r.json()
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
    const track = norm(b.track)
    for (const race of open) {
      if (race.runners?.length || cards >= CARDS_MAX || !race.race_id || !pricedCourses.has(race.course ?? null)) continue
      if (Math.abs(utcMs(race.jump_utc) - t0) > MATCH_MS) continue
      const course = norm((race.course ?? '').replace(' EVE', ''))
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
  for (const b of need) {
    const t0 = Date.parse(b.race_dt)
    for (const race of open) {
      if (Math.abs(utcMs(race.jump_utc) - t0) > MATCH_MS) continue
      const hit = (race.runners ?? []).find((x: any) => Number(x.number) === b.trap && norm(x.name) === norm(b.dog))
      if (!hit) continue
      const price = Number(hit.win_odds)
      if (hit.win_odds && !hit.scratched && price > 1) {
        rows.push({ race_id: b.race_id, trap: b.trap, price, frac: hit.win_frac ?? '', seen_at: now.toISOString() })
      }
      break
    }
  }
  if (rows.length) {
    // ignoreDuplicates: the first price seen is kept
    const { error } = await sb.from('gh_bet365').upsert(rows, { onConflict: 'race_id,trap', ignoreDuplicates: true })
    if (error) throw new Error('Saving bet365 prices failed')
  }
  const line = `${priced.length} of ${ukIre.length} UK/IRE races priced; ${need.length} bets needed a price, ${rows.length} found` +
    (cards ? ` (${cards} race card${cards === 1 ? '' : 's'} asked for)` : '')
  log.push(`MoviOdds: ${line}`)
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
    await part('projected_sp', () => saveProjectedSp(sb))
  }
  await part('bet365', () => saveBet365(sb, log))
  for (const line of log) console.log(line)
  console.log(`greyhounds-betfair: ${JSON.stringify(out)}`)
  return Response.json(out, { status: failed.length ? 500 : 200 })
})
