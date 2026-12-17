import { formatGBP } from '../utils/format'
import { addDays, dayMonth, longDay } from './health/dates'

// Live picks count from this day. Earlier live days are test days.
export const LIVE_START = '2026-12-10'

// Betfair's commission on winnings, already taken off the Betfair SP figures (gh_races.*_pl_bsp).
export const BSP_COMMISSION = 5

// The model's picks by its own win chance (the bands in the gh_days view).
export const BANDS = [
  { key: 'low', label: 'Under 25%' },
  { key: 'mid', label: '25% to 34%' },
  { key: 'high', label: '35% or more' },
]

const pence = (v) => Math.round((Number(v) || 0) * 100)

// A picker's record: n races at £1 each, how many it won, and the profit or loss in pounds.
export function score(n, wins, plPence) {
  return { n, wins, pl: plPence / 100 }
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
    // the model's winners whose SP isn't in yet: they count £0 until it is (Betfair's same-day result has none)
    spDue: count('model_sp_due'),
    fav: pick('fav'),
    rp: pick('rp'),
    bands: { low: pick('low'), mid: pick('mid'), high: pick('high'), highFav: pick('high_fav') },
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
  if (race.status === 'void') return { tone: 'none', label: 'Void' }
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
export const ukClock = (iso) => ukTimeFormat.format(new Date(iso))
export const ukDay = (ms = Date.now()) => ukDayFormat.format(new Date(ms))

// Races still to run first (next one at the top), then the ones that have run, latest first.
export function splitRaces(races, now = Date.now()) {
  const byTime = [...races].sort((a, b) => a.race_dt.localeCompare(b.race_dt))
  const toCome = byTime.filter((r) => Date.parse(r.race_dt) > now)
  const rest = byTime.filter((r) => Date.parse(r.race_dt) <= now).reverse()
  return { toCome, rest }
}

// The picks of one day, added up the same way as gh_days.
// One day's figures, from its gh_days row: the same numbers the scoreboard and the charts add up, so the
// day line can never disagree with them.
export function dayTotals(row) {
  const n = (k) => Number(row?.[k]) || 0
  return {
    races: n('races'),
    model: score(n('model_n'), n('model_wins'), pence(row?.model_pl)),
    spDue: n('model_sp_due'),
    toRun: n('pending'),
    skipped: n('skipped'),
    notCounted: n('not_counted'),
    settled: n('races') - n('pending') - n('skipped') - n('not_counted'),
  }
}

// ---- bets: the live bets (gh_bets), from 10 Dec 2026

// The bet rule. The job decides the bets (greyhounds/bets.py); this is only for the words on the page.
// The model's top pick is a bet when its win chance is 40 or more (1 unit), or 50 or more (2 units).
export const BET_RULE = { one: 40, two: 50 }

// The model's next retrain. It isn't automatic: it's trained from the research copy's database on the Mac
// (~/greyhounds), then model_v4.json is replaced here. Change this date when the next one is planned.
export const NEXT_RETRAIN = '2027-01-01'

// The prices each bet is scored at, and the gh_bets column with its units won or lost there.
// No Betfair SP for the live bets: Betfair's delayed app key never returns one (the 2026 test still has it).
export const PRICES = [
  { key: 'b365', pl: 'pl_b365', label: 'bet365', prose: 'bet365', title: 'At bet365 (Best Odds Guaranteed)' },
  { key: 'bookie', pl: 'pl_bookie', label: 'Bookmaker SP', prose: 'bookmaker SP', title: 'At bookmaker SP' },
]

const hundredths = (v) => Math.round(Number(v) * 100) // added up in hundredths of a unit, so nothing drifts
const byRaceTime = (a, b) => Date.parse(a.race_dt) - Date.parse(b.race_dt) || a.race_id.localeCompare(b.race_id)
export const isSettled = (bet) => bet.status === 'won' || bet.status === 'lost'
// Our dog didn't run: the stake comes back (0 units), so the bet is left out of every total.
export const isVoid = (bet) => bet.status === 'void'

// A winner whose bookmaker SP isn't in yet, counted at its bet365 price in the bookmaker SP total until it is
// (greyhounds/bets.py).
export const spPending = (bet) => bet.status === 'won' && bet.bookie_sp == null && bet.pl_bookie != null

// Each price's total over the settled bets that have it: { b365: { n, won, staked, pl, atB365 }, ... }. atB365: for
// the bookmaker SP, the winners in it at their bet365 price until their SP is in.
export function priceTotals(bets) {
  return Object.fromEntries(
    PRICES.map((p) => {
      const list = bets.filter((b) => isSettled(b) && b[p.pl] != null)
      return [
        p.key,
        {
          n: list.length,
          won: list.filter((b) => b.status === 'won').length,
          staked: list.reduce((t, b) => t + Number(b.stake), 0),
          pl: list.reduce((t, b) => t + hundredths(b[p.pl]), 0) / 100,
          atB365: p.key === 'bookie' ? list.filter(spPending).length : 0,
        },
      ]
    }),
  )
}

// Every pick at 1 unit at bet365 with Best Odds Guaranteed (gh_races.model_units, added up a day at a time in
// gh_days): today, this month and since live tracking began. n is the picks settled (so the units staked), void the
// ones that didn't run, noPrice the settled ones left out because bet365 never priced them (no SP fallback), and
// atSp any counted at SP before that change (none from 18 Dec 2026).
export function pickTotals(days, today) {
  const add = (list) => {
    const sum = (k) => list.reduce((t, d) => t + (Number(d[k]) || 0), 0)
    const n = sum('units_n')
    const pl = list.reduce((t, d) => t + hundredths(d.units_pl ?? 0), 0) / 100
    return { n, won: sum('units_wins'), pl, returned: n + pl, void: sum('units_void'), noPrice: sum('units_no_b365'), atSp: n - sum('units_b365_n') }
  }
  return {
    today: add(days.filter((d) => d.day === today)),
    month: add(days.filter((d) => d.day.slice(0, 7) === today.slice(0, 7))),
    total: add(days),
  }
}

// One row a day, newest first: bets, won, units staked and units at each price (null before any has settled).
export function betDays(bets) {
  const days = [...new Set(bets.map((b) => b.day))].sort().reverse()
  return days.map((day) => {
    const list = bets.filter((b) => b.day === day)
    const t = priceTotals(list)
    return {
      day,
      bets: list.length,
      won: list.filter((b) => b.status === 'won').length,
      staked: list.filter((b) => !isVoid(b)).reduce((s, b) => s + Number(b.stake), 0),
      ...Object.fromEntries(PRICES.map((p) => [p.key, t[p.key].n ? t[p.key].pl : null])),
    }
  })
}

// The running profit at each price: one point per settled bet in race order, after a start at 0.
// A bet without a price leaves that line where it was (null, joined over).
export function runningProfit(bets) {
  const settled = bets.filter(isSettled).sort(byRaceTime)
  const sum = Object.fromEntries(PRICES.map((p) => [p.key, 0]))
  const has = Object.fromEntries(PRICES.map((p) => [p.key, settled.some((b) => b[p.pl] != null)]))
  const points = [{ i: 0, ...Object.fromEntries(PRICES.map((p) => [p.key, has[p.key] ? 0 : null])) }]
  settled.forEach((bet, k) => {
    const point = { i: k + 1, bet }
    for (const p of PRICES) {
      if (bet[p.pl] == null) continue
      sum[p.key] += hundredths(bet[p.pl])
      point[p.key] = sum[p.key] / 100
    }
    points.push(point)
  })
  return { points, settled, has }
}

// One day's bets in race order.
export const dayBets = (bets, day) => bets.filter((b) => b.day === day).sort(byRaceTime)

// ---- the Results tab: the bets added up, split, month by month

// Units per 100 bets: the rate to compare groups of different sizes (never a percentage).
export const per100 = (t) => (t.n ? Math.round((t.pl / t.n) * 100 * 100) / 100 : null)

// The biggest drop from a high at a price: the deepest fall of the running total below a high point (the start
// counts as one), in units, and the bets from that high to the low. { units: 0, bets: 0 } if it never fell.
export function biggestDrop(bets, key = 'b365') {
  const col = PRICES.find((p) => p.key === key).pl
  let total = 0
  let peak = 0
  let peakAt = 0
  let drop = { units: 0, bets: 0 }
  bets.filter((b) => isSettled(b) && b[col] != null).sort(byRaceTime).forEach((b, i) => {
    total += hundredths(b[col])
    if (total > peak) {
      peak = total
      peakAt = i + 1
    } else if (peak - total > drop.units * 100) {
      drop = { units: (peak - total) / 100, bets: i + 1 - peakAt }
    }
  })
  return drop
}

// Settled, void and still to run, for the summary line: "75 settled · 2 void · 3 to run".
export function betCounts(bets) {
  const settled = bets.filter(isSettled).length
  const voided = bets.filter(isVoid).length
  return { settled, void: voided, toRun: bets.length - settled - voided }
}
export const countsText = (c) =>
  [`${count(c.settled)} settled`, c.void && `${count(c.void)} void`, c.toRun && `${count(c.toRun)} to run`].filter(Boolean).join(' · ')

const naturally = (a, b) => a.localeCompare(b, 'en-GB', { numeric: true })

// The ways the Results tab splits the bets. Stake in its own order, grades A1, A2 … A10, tracks by bets placed.
export const RESULT_SPLITS = [
  { value: 'stake', label: 'Stake', of: (b) => String(b.stake), name: (v) => stakeText(v), sort: (a, b) => naturally(a.value, b.value) },
  { value: 'track', label: 'Track', of: (b) => b.track || 'Unknown', name: (v) => v, sort: (a, b) => b.bets.length - a.bets.length || naturally(a.value, b.value) },
  { value: 'grade', label: 'Grade', of: (b) => (b.grade || '').trim().toUpperCase() || 'Ungraded', name: (v) => v, sort: (a, b) => naturally(a.value, b.value) },
]

// The bets in each group of a split: [{ value, name, bets }].
export function splitBets(bets, split) {
  const groups = new Map()
  for (const b of bets) {
    const v = split.of(b)
    groups.set(v, [...(groups.get(v) ?? []), b])
  }
  return [...groups.entries()].map(([value, list]) => ({ value, name: split.name(value), bets: list })).sort(split.sort)
}

// One row a month, oldest first: 'YYYY-MM' and its bets.
export function betMonths(bets) {
  const months = new Map()
  for (const b of [...bets].sort(byRaceTime)) months.set(b.day.slice(0, 7), [...(months.get(b.day.slice(0, 7)) ?? []), b])
  return [...months.entries()].map(([month, list]) => ({ month, bets: list }))
}

// Where a bet stands: Won / Lost / Void / To run / Result due, as a word (never colour alone).
export function betStatus(bet, now = Date.now()) {
  if (bet.status === 'won') return { tone: 'won', label: bet.result === 'provisional' ? 'Won (provisional)' : 'Won' }
  if (bet.status === 'lost') return { tone: 'lost', label: 'Lost' }
  if (bet.status === 'void') return { tone: 'none', label: 'Void' }
  return { tone: 'none', label: Date.parse(bet.race_dt) > now ? 'To run' : 'Result due' }
}

// What bet365 pays a winner: its first price, or the bookmaker SP when that's bigger (Best Odds Guaranteed).
// A loser has an SP too, but loses its stake at any price, so this is for winners only.
export const bogApplies = (bet) =>
  bet.status === 'won' && bet.b365 != null && bet.bookie_sp != null && Number(bet.bookie_sp) > Number(bet.b365)

// A price as bookmakers show it where we have that ('6/4'), else decimal ('2.50').
export const odds = (v) => (v == null ? '—' : Number(v).toFixed(2))

// ---- words and numbers

const unitFormat = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
// +2.69, -1.00, 0.00: units won or lost
export const units = (v) => unitFormat.format(Math.round((v || 0) * 100) / 100 || 0)
export const unitsText = (v) => `${units(v)} units`
// 1 unit, 2 units
export const stakeText = (stake) => `${Number(stake).toLocaleString('en-GB')} unit${Number(stake) === 1 ? '' : 's'}`

export const signed = (v) => formatGBP(v || 0, { pence: true, showSign: true })
export const price = (v) => (v == null ? null : Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 }))
export const count = (n) => Number(n || 0).toLocaleString('en-GB')
export const races = (n) => `${count(n)} race${n === 1 ? '' : 's'}`
// The model's winners still waiting for their SP (counted £0 until it comes), in words.
export const spDueText = (n) => (n ? `${count(n)} winner${n === 1 ? "'s SP" : "s' SPs"} to come` : '')
export const dayLabel = (day) => longDay(day)
export const shortDay = (day) => dayMonth(day)

// '2026-10-14 to 2026-12-08' -> '14 Oct to 8 Dec'. When the dates span more than one year, each keeps its year:
// '2025-12-15 to 2026-03-09 and 2026-10-14 to 2026-12-08' -> '15 Dec 2025 to 9 Mar 2026 and 14 Oct 2026 to 8 Dec 2026'
export function trainedRange(text) {
  const iso = /\d{4}-\d{2}-\d{2}/g
  const years = new Set(((text || '').match(iso) ?? []).map((d) => d.slice(0, 4)))
  return (text || '').replace(iso, (d) => (years.size > 1 ? `${dayMonth(d)} ${d.slice(0, 4)}` : dayMonth(d)))
}

// The replay periods, as words: [['2026-01-05', '2026-03-08'], ['2026-10-28', '2026-12-09']] -> '5 Jan to 8 Mar and 28 Oct to 9 Dec'
export const periodsText = (periods) => periods.map(([a, b]) => `${dayMonth(a)} to ${dayMonth(b)}`).join(' and ')
