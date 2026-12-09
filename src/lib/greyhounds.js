import { formatGBP } from '../utils/format'
import { addDays, dayMonth, longDay } from './health/dates'

// Live picks count from this day. Earlier live days are test days.
export const LIVE_START = '2026-12-10'

// Betfair's commission on winnings, already taken off the Betfair SP figures (gh_races.*_pl_bsp).
export const BSP_COMMISSION = 5

// The betting rule on trial, for the Bets view: a bet is any model pick with a win chance of at
// least minChance (%), staked flat at `stake` units. Change them here and the page follows.
export const BET_RULE = { minChance: 35, stake: 1 }

// The model's picks by its own win chance (the bands in the gh_days view). The top one is marked
// as the rule on trial while the rule starts where it does.
export const BANDS = [
  { key: 'low', label: 'Under 25%' },
  { key: 'mid', label: '25% to 34%' },
  { key: 'high', label: '35% or more', trial: BET_RULE.minChance === 35 },
]

const pence = (v) => Math.round((Number(v) || 0) * 100)

// A picker's record: n races at £1 each, with strike rate and ROI as percentages.
export function score(n, wins, plPence) {
  return { n, wins, pl: plPence / 100, strike: n ? (wins / n) * 100 : null, roi: n ? plPence / n : null }
}

// Adds up gh_days rows (one per day) into what the scoreboard and cards show.
export function totals(days) {
  const count = (k) => days.reduce((t, d) => t + (Number(d[k]) || 0), 0)
  const money = (k) => days.reduce((t, d) => t + pence(d[k]), 0)
  const pick = (prefix) => score(count(`${prefix}_n`), count(`${prefix}_wins`), money(`${prefix}_pl`))
  return {
    races: count('races'),
    skipped: count('skipped'),
    pending: count('pending'),
    notCounted: count('not_counted'),
    model: pick('model'),
    fav: pick('fav'),
    rp: pick('rp'),
    bands: { low: pick('low'), mid: pick('mid'), high: pick('high'), highFav: pick('high_fav') },
    atOpen: score(count('open_n'), count('open_wins'), money('open_pl')),
    atSp: score(count('open_n'), count('open_wins'), money('open_sp_pl')),
    moves: { shortened: count('shortened'), steady: count('steady'), drifted: count('drifted') },
    // like for like: races with an official result and a Betfair SP, at each price
    bsp: {
      model: score(count('model_bsp_n'), count('model_bsp_wins'), money('model_bsp_pl')),
      modelSp: score(count('model_bsp_n'), count('model_bsp_wins'), money('model_bsp_sp_pl')),
      fav: score(count('fav_bsp_n'), count('fav_bsp_wins'), money('fav_bsp_pl')),
      favSp: score(count('fav_bsp_n'), count('fav_bsp_wins'), money('fav_bsp_sp_pl')),
    },
  }
}

// Days of one kind, oldest first. Live test days are left out of every total.
export function daysOf(rows, kind) {
  return rows
    .filter((d) => d.kind === kind && !(kind === 'live' && d.test))
    .sort((a, b) => a.day.localeCompare(b.day))
}

// The days the picks table can show for a kind, newest first, test days included.
export const tableDays = (rows, kind) =>
  [...new Set(rows.filter((d) => d.kind === kind).map((d) => d.day))].sort().reverse()

const monthName = (month) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

// Periods for the totals: everything, the last 7 or 28 days with races, and each month.
export function periodOptions(days) {
  const months = [...new Set(days.map((d) => d.day.slice(0, 7)))].sort().reverse()
  return [
    { value: 'all', label: 'All' },
    { value: '7', label: 'Last 7 days' },
    { value: '28', label: 'Last 28 days' },
    ...months.map((m) => ({ value: m, label: monthName(m) })),
  ]
}

// Last N days counts back from the newest day with races, so it works for replays too.
export function inPeriod(days, period) {
  if (period === 'all') return days
  const last = days.at(-1)?.day
  if (/^\d+$/.test(period)) return last ? days.filter((d) => d.day > addDays(last, -Number(period))) : []
  return days.filter((d) => d.day.startsWith(period))
}

// One point a day: each picker's profit that day and in total so far.
export function dailySeries(days) {
  let model = 0
  let fav = 0
  let rp = 0
  const hasRp = days.some((d) => Number(d.rp_n) > 0)
  return days.map((d) => {
    model += pence(d.model_pl)
    fav += pence(d.fav_pl)
    rp += pence(d.rp_pl)
    return {
      day: d.day,
      n: Number(d.model_n) || 0,
      wins: Number(d.model_wins) || 0,
      rpN: Number(d.rp_n) || 0,
      model: pence(d.model_pl) / 100,
      modelTotal: model / 100,
      favTotal: fav / 100,
      rpTotal: hasRp ? rp / 100 : null,
    }
  })
}

// ---- one race

// What happened to the model's pick, as a word (never colour alone) and its P/L.
export function outcome(race, now = Date.now()) {
  if (race.status === 'skipped') return { tone: 'none', label: 'Skipped' }
  if (race.status === 'not counted') return { tone: 'none', label: 'Not counted' }
  if (race.status === 'pending') {
    const started = Date.parse(race.race_dt) <= now
    const today = race.day >= ukDay(now)
    return { tone: 'none', label: !started ? 'To run' : today ? 'Result due' : 'No result' }
  }
  if (race.model_won === 1) return { tone: 'won', label: 'Won', pl: Number(race.model_pl) }
  return { tone: 'lost', label: 'Lost', pl: Number(race.model_pl) }
}

const ukTimeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
const ukDayFormat = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/London' })
export const raceTime = (race) => ukTimeFormat.format(new Date(race.race_dt))
export const ukDay = (ms = Date.now()) => ukDayFormat.format(new Date(ms))

// Races still to run first (next one at the top), then the ones that have run, latest first.
export function splitRaces(races, now = Date.now()) {
  const byTime = [...races].sort((a, b) => a.race_dt.localeCompare(b.race_dt))
  const toCome = byTime.filter((r) => Date.parse(r.race_dt) > now)
  const rest = byTime.filter((r) => Date.parse(r.race_dt) <= now).reverse()
  return { toCome, rest }
}

// The picks of one day, added up the same way as gh_days.
export function dayTotals(races) {
  const counted = races.filter((r) => r.model_won !== null && r.model_won !== undefined)
  return {
    model: score(counted.length, counted.reduce((t, r) => t + r.model_won, 0), counted.reduce((t, r) => t + pence(r.model_pl), 0)),
    toRun: races.filter((r) => r.status === 'pending').length,
    skipped: races.filter((r) => r.status === 'skipped').length,
    notCounted: races.filter((r) => r.status === 'not counted').length,
    settled: races.filter((r) => r.status === 'settled').length,
  }
}

// ---- bets: the rule on trial (BET_RULE)

// A bet is a model pick the rule takes. Skipped races and picks made after the off are never bets.
export const isBet = (race, rule = BET_RULE) =>
  race.model_trap != null &&
  race.win_chance != null &&
  race.win_chance >= rule.minChance &&
  race.status !== 'skipped' &&
  race.status !== 'not counted'

const byRaceTime = (a, b) => Date.parse(a.race_dt) - Date.parse(b.race_dt) || a.race_id.localeCompare(b.race_id)

// The bets at one price, bet by bet in race order. plOf gives a bet's P/L for 1 unit, or null when
// that price isn't known for it. Adding up is done in hundredths of a unit and only then scaled by
// the stake, so nothing drifts. The biggest drop is the largest fall from a high point (the start
// counts as one) to a later low point; from is -1 when it fell from the start.
function atPrice(bets, plOf, stake) {
  const toUnits = (h) => (h * stake) / 100
  let total = 0
  let n = 0
  let wins = 0
  let peak = { total: 0, i: -1, n: 0 }
  let drop = null
  const running = bets.map((b, i) => {
    const pl = plOf(b)
    if (pl == null) return null
    n += 1
    if (b.model_won === 1) wins += 1
    total += pence(pl)
    if (total >= peak.total) peak = { total, i, n }
    else if (!drop || peak.total - total > drop.size) drop = { size: peak.total - total, from: peak.i, to: i, bets: n - peak.n }
    return toUnits(total)
  })
  const days = bets.filter((b) => plOf(b) != null).map((b) => b.day)
  return {
    n,
    wins,
    pl: toUnits(total),
    roi: n ? total / n : null, // % of the stakes: the same for any stake
    drop: drop && { units: toUnits(drop.size), from: drop.from, to: drop.to, bets: drop.bets },
    running,
    first: days[0],
    last: days.at(-1),
  }
}

// The rule's settled bets, oldest first, at Betfair SP (commission already off model_pl_bsp) and at
// the bookmakers' SP. Bookmaker SP counts official results only: until the official result comes, a
// live race's model_pl is at Betfair SP without commission.
export function betResults(bets, stake = BET_RULE.stake) {
  const settled = bets.filter((b) => b.model_won === 0 || b.model_won === 1).sort(byRaceTime)
  const wins = settled.filter((b) => b.model_won === 1).length
  const bspOf = (b) => b.model_pl_bsp ?? null
  const spOf = (b) => (b.result_source === 'official' ? b.model_pl ?? null : null)
  const bsp = atPrice(settled, bspOf, stake)
  const sp = atPrice(settled, spOf, stake)
  // like for like, when the two prices don't cover the same bets
  const same = settled.filter((b) => bspOf(b) != null && spOf(b) != null)
  return {
    n: settled.length,
    wins,
    strike: settled.length ? (wins / settled.length) * 100 : null,
    bsp,
    sp,
    both: { n: same.length, bsp: atPrice(same, bspOf, stake).pl, sp: atPrice(same, spOf, stake).pl },
    bets: settled,
    // one point a bet for the running P/L chart, after a starting point at 0
    points: [
      { i: 0, bsp: bsp.n ? 0 : null, sp: sp.n ? 0 : null },
      ...settled.map((bet, k) => ({ i: k + 1, bet, bsp: bsp.running[k], sp: sp.running[k] })),
    ],
  }
}

// One day's bets in race order.
export const dayBets = (bets, day) => bets.filter((b) => b.day === day).sort(byRaceTime)

// How one bet did, in units at each price (null where that price isn't known yet).
export function betOutcome(bet, now = Date.now(), stake = BET_RULE.stake) {
  const o = outcome(bet, now)
  if (o.tone === 'none') return { tone: o.tone, label: o.label, bsp: null, sp: null }
  const inUnits = (v) => (v == null ? null : (pence(v) * stake) / 100)
  return {
    tone: o.tone,
    label: o.label,
    bsp: inUnits(bet.model_pl_bsp),
    sp: bet.result_source === 'official' ? inUnits(bet.model_pl) : null,
  }
}

// ---- words and numbers

const unitFormat = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const plainFormat = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// +2.69, -1.00, 0.00: units won or lost
export const units = (v) => unitFormat.format(Math.round((v || 0) * 100) / 100 || 0)
export const unitsText = (v) => `${units(v)} units`
// a size without a sign, such as a drop
export const unitSize = (v) => `${plainFormat.format(Math.abs(v || 0))} units`
// 1 unit, 2 units, 0.5 units
export const stakeText = (stake = BET_RULE.stake) => `${stake.toLocaleString('en-GB')} unit${stake === 1 ? '' : 's'}`
export const ruleText = (rule = BET_RULE) => `${rule.minChance}% win chance or more, ${stakeText(rule.stake)} each`

export const signed = (v) => formatGBP(v || 0, { pence: true, showSign: true })
export const percent = (v, showSign = false) =>
  v == null ? '—' : `${showSign && v > 0 ? '+' : ''}${(Math.round(v * 10) / 10 || 0).toLocaleString('en-GB')}%`
export const price = (v) => (v == null ? null : Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 }))
export const count = (n) => Number(n || 0).toLocaleString('en-GB')
export const races = (n) => `${count(n)} race${n === 1 ? '' : 's'}`
export const dayLabel = (day) => longDay(day)
export const shortDay = (day) => dayMonth(day)

// '2026-10-14 to 2026-12-08' -> '14 Oct to 8 Dec'
export const trainedRange = (text) =>
  (text || '').split(' to ').map((d) => (/^\d{4}-\d{2}-\d{2}$/.test(d.trim()) ? dayMonth(d.trim()) : d)).join(' to ')
