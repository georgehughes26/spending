// greyhounds-betfair: the only part that talks to Betfair. Runs from a Supabase server in London
// (Betfair blocks GitHub's US servers). Started every 15 minutes by the timer in
// supabase/greyhounds_timer.sql. Each run:
//   1. saves the Betfair list of UK greyhound races and runners (today and early tomorrow)
//   2. saves each runner's OPENING price, once, for races that haven't started
//   3. saves same-day results: winner(s) and every runner's Betfair Starting Price
// Secrets (Edge Functions > Secrets): BETFAIR_APP_KEY, BETFAIR_USERNAME, BETFAIR_PASSWORD, GH_CRON_SECRET.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const API = 'https://api.betfair.com/exchange/betting/rest/v1.0/'
const LOGIN = 'https://identitysso.betfair.com/api/login'
const GREYHOUNDS = '4339'
const MIN_SIZE = 2 // ignore prices with under £2 available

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

async function saveOpeningPrices(sb: Sb) {
  const now = new Date().toISOString()
  const { data: markets } = await sb.from('gh_bf_markets').select('market_id, runners').gt('race_dt', now)
  if (!markets?.length) return 0
  const ids = markets.map((m: any) => m.market_id)
  const { data: have } = await sb.from('gh_bf_prices').select('market_id').in('market_id', ids)
  const count: Record<string, number> = {}
  for (const p of have ?? []) count[p.market_id] = (count[p.market_id] ?? 0) + 1
  const need = markets.filter((m: any) => (count[m.market_id] ?? 0) < m.runners.length).map((m: any) => m.market_id)
  let saved = 0
  for (let i = 0; i < need.length; i += 40) {
    const books = await api(sb, 'listMarketBook', { marketIds: need.slice(i, i + 40), priceProjection: { priceData: ['EX_BEST_OFFERS'] } })
    const rows = []
    for (const b of books) {
      if (b.status !== 'OPEN' || b.inplay) continue
      for (const r of b.runners ?? []) {
        const best = r?.ex?.availableToBack?.[0]
        if (r.status !== 'ACTIVE' || !best || (best.size ?? 0) < MIN_SIZE) continue
        rows.push({ market_id: b.marketId, selection_id: String(r.selectionId), price: best.price, size: best.size, seen_at: now })
      }
    }
    if (rows.length) {
      // ignoreDuplicates: a runner that already has an opening price keeps it
      const { error } = await sb.from('gh_bf_prices').upsert(rows, { onConflict: 'market_id,selection_id', ignoreDuplicates: true })
      if (error) throw new Error('Saving prices failed')
      saved += rows.length
    }
  }
  return saved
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

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== env('GH_CRON_SECRET')) return new Response('Not allowed', { status: 401 })
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const out: Record<string, unknown> = {}
  try {
    TOKEN = await session(sb)
    out.races = await saveMarkets(sb)
    out.opening_prices = await saveOpeningPrices(sb)
    out.results = await saveResults(sb)
    return Response.json(out)
  } catch (e) {
    // Never echo Betfair's or the database's own words: logs may be visible.
    return Response.json({ ...out, error: (e as Error).message }, { status: 500 })
  }
})
