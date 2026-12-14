import { dayMonth, weekday } from './health/dates'

// The Horses page's sums and words (~/horses/HORSES_SPEC.md). The jobs pick and settle (horses/picks.py,
// horses/settle.py); this only adds up what they saved. Stakes are per part: 1 means 1u win + 1u place.

// The bet rule, for the words on the page.
export const RULE = { two: 0.2, perPoint: 0.05, lo: 2, hi: 12 }

export const PICK_TIMES = [
  { value: '0930', label: '09:30' },
  { value: '1100', label: '11:00' },
]
// '0930' -> '09:30'
export const pickLabel = (t) => (/^\d{4}$/.test(t ?? '') ? `${t.slice(0, 2)}:${t.slice(2)}` : t ?? '')

// The prices each bet is scored at, and the horse_bets column with its units won or lost there.
// The Betfair SP figure is the win part alone, less 5% commission: a comparison, not the bet.
export const PRICES = [
  { key: 'bog', pl: 'pl_bog', label: 'bet365 · BOG', short: 'bet365' },
  { key: 'sp', pl: 'pl_sp', label: 'Bookmaker SP', short: 'SP' },
  { key: 'bsp', pl: 'pl_bsp_win', label: 'Betfair SP · win part', short: 'Betfair SP' },
]
const priceOf = (key) => PRICES.find((p) => p.key === key) ?? PRICES[0]

export const RACE_TYPES = { CHASE: 'Chase', HURDLE: 'Hurdle', NHF: 'NH flat', HUNT: 'Hunter chase', OTHER: 'Other' }
export const raceTypeName = (t) => RACE_TYPES[t] ?? 'Other'

// ---- times and days

const ukTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })
const ukDate = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/London' })
export const ukClock = (iso) => (iso ? ukTime.format(new Date(iso)) : '')
export const ukDay = (ms = Date.now()) => ukDate.format(new Date(ms))
export const offTime = (bet) => ukClock(bet.off_at) || '—'
export const shortDay = (day) => dayMonth(day)
export const dayName = (day) => `${weekday(day)} ${dayMonth(day)}`
export const count = (n) => Number(n || 0).toLocaleString('en-GB')

// Up to six chart labels, evenly spread across n points.
export function spread(n, labelAt) {
  if (n <= 1) return []
  const k = Math.min(n, 6)
  return Array.from({ length: k }, (_, j) => labelAt(Math.round((j * (n - 1)) / (k - 1))))
}

// ---- prices and terms

// bet365 as bookmakers show it ('7/2'), else decimal ('4.50'); Betfair always decimal ('4.2').
export const odds = (dec, frac) => frac || (dec == null ? null : Number(dec).toFixed(2))
export const exchange = (v) => (v == null ? null : Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 }))

const FRACTIONS = { 0.2: '1/5', 0.25: '1/4', 0.5: '1/2', 0.333: '1/3' }
export const fracText = (f) => FRACTIONS[Math.round(Number(f) * 1000) / 1000] ?? String(f)
// 3, 0.2 -> '3 places at 1/5'; 0 -> 'win only'
export const termsText = (places, frac) => (!Number(places) ? 'win only' : `${places} places at ${fracText(frac)}`)

const ORDINAL = (n) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}
// '2nd of 14', 'PU of 9', or null before the result
export function finishText(bet) {
  const of = bet.field_at_off ? ` of ${bet.field_at_off}` : ''
  if (bet.pos) return `${ORDINAL(bet.pos)}${of}`
  if (bet.pos_text) return `${bet.pos_text}${of}`
  return null
}

// ---- where a bet stands

const hundredths = (v) => Math.round(Number(v) * 100) // added up in hundredths of a unit, so nothing drifts
export const pairKey = (b) => `${b.race_id}|${b.selection_id}`
export const isVoid = (bet) => bet.result === 'void'
export const isSettled = (bet) => bet.settled_at != null && !isVoid(bet) // won, placed or lost
export const isDone = (bet) => bet.settled_at != null
export const byOff = (a, b) =>
  Date.parse(a.off_at) - Date.parse(b.off_at) || a.race_id.localeCompare(b.race_id) || a.pick_time.localeCompare(b.pick_time)

// Won / Placed / Lost / Void once settled (about half an hour after the race, with Sporting Life's result and SP). Before that,
// Betfair's result from the day, marked provisional; else To run / Result due. Always a word, never colour alone.
// live: the pick's horse_results row, if read.
export function betStatus(bet, now = Date.now(), live = null) {
  if (bet.result === 'won') return { tone: 'won', text: 'Won' }
  if (bet.result === 'placed') return { tone: 'placed', text: 'Placed' }
  if (bet.result === 'lost') return { tone: 'lost', text: 'Lost' }
  if (bet.result === 'void') return { tone: 'off', text: 'Void' }
  if (live?.nonrunner) return { tone: 'off', text: 'Non-runner', provisional: true }
  if (live?.bf_won) return { tone: 'won', text: 'Won', provisional: true }
  if (live?.bf_placed) return { tone: 'placed', text: 'Placed', provisional: true }
  if (live?.bf_won === false && live?.bf_placed === false) return { tone: 'lost', text: 'Lost', provisional: true }
  return Date.parse(bet.off_at) > now ? { tone: 'run', text: 'To run' } : { tone: 'due', text: 'Result due' }
}

// Units staked on a bet at a price: both parts, or the win part alone for the Betfair SP comparison.
export const stakedAt = (bet, key = 'bog') => (key === 'bsp' ? 1 : 2) * Number(bet.stake)

// The settled bets that have a figure at a price: { n, won, placed (place part paid, winners included), staked, pl }.
export function totals(bets, key = 'bog') {
  const col = priceOf(key).pl
  const list = bets.filter((b) => isSettled(b) && b[col] != null)
  return {
    n: list.length,
    won: list.filter((b) => b.result === 'won').length,
    placed: list.filter((b) => b.result === 'won' || b.result === 'placed').length,
    staked: list.reduce((t, b) => t + stakedAt(b, key), 0),
    pl: list.reduce((t, b) => t + hundredths(b[col]), 0) / 100,
  }
}

// Units per 100 bets: the rate to compare groups of different sizes (never a percentage).
export const per100 = (t) => (t.n ? Math.round((t.pl / t.n) * 100 * 100) / 100 : null)

// The running profit at each price: one point per settled bet in race order, after a start at 0.
// A bet without a figure at a price leaves that line where it was.
export function runningProfit(bets) {
  const settled = bets.filter(isSettled).sort(byOff)
  const sum = Object.fromEntries(PRICES.map((p) => [p.key, 0]))
  const points = [{ bet: null, ...sum }]
  for (const bet of settled) {
    for (const p of PRICES) if (bet[p.pl] != null) sum[p.key] += hundredths(bet[p.pl])
    points.push({ bet, ...Object.fromEntries(PRICES.map((p) => [p.key, sum[p.key] / 100])) })
  }
  return { points, settled }
}

// The worst losing run at a price: the deepest fall from a high point of the running total, in units (0 if none),
// and the bets it took.
export function worstRun(bets, key = 'bog') {
  const col = priceOf(key).pl
  let total = 0
  let peak = 0
  let peakAt = 0
  let worst = { units: 0, bets: 0 }
  bets.filter((b) => isSettled(b) && b[col] != null).sort(byOff).forEach((b, i) => {
    total += hundredths(b[col])
    if (total > peak) {
      peak = total
      peakAt = i + 1
    } else if (peak - total > worst.units * 100) {
      worst = { units: (peak - total) / 100, bets: i + 1 - peakAt }
    }
  })
  return worst
}

// Groups for the Results tab, in a fixed order.
export const SPLITS = [
  { value: 'time', label: 'Pick time', of: (b) => b.pick_time, name: (v) => `${pickLabel(v)} picks`, order: ['0930', '1100'] },
  { value: 'stake', label: 'Stake', of: (b) => String(b.stake), name: (v) => `${v}u each-way`, order: ['1', '2'] },
  { value: 'type', label: 'Race type', of: (b) => b.race_type ?? 'OTHER', name: raceTypeName, order: ['CHASE', 'HURDLE', 'NHF', 'HUNT', 'OTHER'] },
]

export function splitBy(bets, split) {
  const groups = new Map()
  for (const b of bets) {
    const v = split.of(b)
    groups.set(v, [...(groups.get(v) ?? []), b])
  }
  const rank = (v) => (split.order.includes(v) ? split.order.indexOf(v) : split.order.length)
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([value, list]) => ({ value, name: split.name(value), bets: list }))
}

// One row a month, oldest first: 'YYYY-MM' and its bets.
export function byMonth(bets) {
  const months = new Map()
  for (const b of [...bets].sort(byOff)) months.set(b.day.slice(0, 7), [...(months.get(b.day.slice(0, 7)) ?? []), b])
  return [...months.entries()].map(([month, list]) => ({ month, bets: list }))
}

// ---- prices through the day (horse_prices labels: 'eve', '0801', '0830' ... and 'T-10')

export const labelRank = (l) => (l === 'eve' ? -1 : l === 'T-10' ? 9999 : /^\d{4}$/.test(l) ? Number(l) : 9998)
export const labelName = (l) => (l === 'eve' ? 'Night before' : l === 'T-10' ? '10 min before the off' : pickLabel(l))
export const labelShort = (l) => (l === 'eve' ? 'Eve' : l === 'T-10' ? 'Off −10' : pickLabel(l))

// A pick's bet365 prices through the day, in time order, leaving out snapshots without a price.
export const priceLine = (rows) =>
  (rows ?? []).filter((r) => r.b365_win != null && !r.nonrunner).sort((a, b) => labelRank(a.label) - labelRank(b.label))

// What a settled bet would have made at another bet365 price, paid as bet365 pays: the better of that price and
// the SP (Best Odds Guaranteed), on the terms at the off. null for void bets and dead heats (left out).
export function plAt(bet, price) {
  if (!isSettled(bet) || bet.dead_heat || price == null) return null
  const sp = bet.sp != null ? Number(bet.sp) : null
  const P = sp != null ? Math.max(Number(price), sp) : Number(price)
  const s = Number(bet.stake)
  const won = bet.result === 'won'
  const placed = won || bet.result === 'placed'
  const win = won ? s * (P - 1) : -s
  const place = !Number(bet.places_at_off) ? win : placed ? s * (P - 1) * Number(bet.frac_at_off) : -s
  return Math.round((win + place) * 10000) / 10000
}

// "What's the best time to bet?": for each snapshot, the settled bets priced then, what they'd have made taken at
// that price, and the difference from the price actually taken on the same bets. Then the same at the SP.
export function bestTime(bets, prices) {
  const rows = new Map()
  const add = (label, n, pl, diff) => {
    const r = rows.get(label) ?? { label, n: 0, pl: 0, diff: 0 }
    rows.set(label, { label, n: r.n + n, pl: r.pl + hundredths(pl), diff: r.diff + hundredths(diff) })
  }
  const counted = bets.filter((b) => isSettled(b) && !b.dead_heat && b.pl_bog != null)
  for (const b of counted) {
    for (const r of priceLine(prices.get(pairKey(b))?.prices)) {
      const pl = plAt(b, r.b365_win)
      if (pl != null) add(r.label, 1, pl, pl - Number(b.pl_bog))
    }
    if (b.pl_sp != null) add('SP', 1, Number(b.pl_sp), Number(b.pl_sp) - Number(b.pl_bog))
  }
  const rank = (l) => (l === 'SP' ? 10000 : labelRank(l))
  return {
    counted: counted.length,
    left: bets.filter((b) => isSettled(b) && b.dead_heat).length,
    rows: [...rows.values()].sort((a, b) => rank(a.label) - rank(b.label)).map((r) => ({ ...r, pl: r.pl / 100, diff: r.diff / 100 })),
  }
}
