import { formatGBP } from '../utils/format'
import { addDays, datesFrom, mondayOf } from './health/dates'

export const START_DATE = '2026-12-01'
export const SPORTS = ['Football', 'Horses', 'Dogs', 'NBA']
export const RESULTS = [
  { value: 'pending', label: 'Pending' },
  { value: 'won', label: 'Won', short: 'W' },
  { value: 'lost', label: 'Lost', short: 'L' },
  { value: 'each_way', label: 'EW', long: 'EW / part', short: 'EW' },
]
export const resultOf = (bet) => RESULTS.find((r) => r.value === bet.result) ?? RESULTS[0]

// No result yet, so it's kept out of every total and chart until it's settled.
export const isPending = (bet) => bet.result === 'pending'
export const totalStaked = (bets) => totalOf(bets, (b) => pence(b.stake))

// Added up in whole pence, so totals never pick up stray fractions.
const pence = (v) => Math.round((Number(v) || 0) * 100)
const totalOf = (bets, pick) => bets.reduce((t, b) => t + pick(b), 0) / 100
const profitPence = (b) => pence(b.returns) - pence(b.stake)

export const profitOf = (bet) => profitPence(bet) / 100
export const money = (v) => formatGBP(v || 0, { pence: true })
export const signed = (v) => formatGBP(v || 0, { pence: true, showSign: true })
// The prices bookmakers show, usual ones first. Any whole number to one
// (3/1) counts as usual too.
const prices = (list) => list.split(/\s+/).map((text) => ({ text, value: text.split('/')[0] / text.split('/')[1] }))
const USUAL = prices(`1/20 1/16 1/14 1/12 1/10 1/9 1/8 1/7 1/6 2/11 1/5 2/9 1/4 2/7 3/10 1/3 4/11 2/5 4/9 1/2 8/15 4/7 8/13 4/6
  8/11 4/5 5/6 10/11 1/1 21/20 11/10 6/5 5/4 13/10 11/8 7/5 6/4 8/5 13/8 17/10 7/4 9/5 15/8 19/10 2/1 21/10 11/5 9/4 12/5
  5/2 13/5 11/4 14/5 3/1 16/5 10/3 7/2 18/5 4/1 9/2 11/2 13/2 15/2 17/2`)
const LESS_USUAL = prices('3/5 7/10 3/4 17/20 9/10 19/20 20/21 23/20 4/3 27/20 29/20 31/20 33/20 37/20 39/20 23/10 27/10 29/10 31/10 17/5 15/4 19/5')

// The price that turns this stake into this profit, to the penny. If no
// bookmaker price does (like an acca), it's a number to one, such as 7.43/1.
function priceFor(profit, stake) {
  if (!(profit > 0) || !(stake > 0)) return null
  const value = profit / stake
  const whole = Math.round(value)
  const off = (p) => Math.abs(p.value - value)
  const match = (list) => {
    const best = list.reduce((a, b) => (off(b) < off(a) ? b : a))
    return off(best) * stake < 1 ? best.text : null
  }
  const text = match(whole > 0 ? [...USUAL, { text: `${whole}/1`, value: whole }] : USUAL) ?? match(LESS_USUAL)
  if (text) return text === '1/1' ? 'Evens' : text
  return `${value.toLocaleString('en-GB', { maximumFractionDigits: 2 })}/1`
}

// Worked out from what came back. An EW bet is taken as placed but not won, at
// 1/5 odds: half the stake is lost, the other half pays a fifth of the price.
export function oddsOf(bet) {
  const stake = pence(bet.stake)
  if (bet.result === 'won') return priceFor(profitPence(bet), stake)
  if (bet.result === 'each_way') return priceFor(pence(bet.returns) - stake / 2, stake / 10)
  return null
}

export const percent = (v, showSign = false) => (v == null ? '—' : `${showSign && v > 0 ? '+' : ''}${(Math.round(v * 10) / 10 || 0).toLocaleString('en-GB')}%`)

// Everything below here works on settled bets only.
export function summarise(bets) {
  const staked = totalStaked(bets)
  const returned = totalOf(bets, (b) => pence(b.returns))
  const profit = totalOf(bets, profitPence)
  const count = (result) => bets.filter((b) => b.result === result).length
  const won = count('won')
  return {
    bets: bets.length,
    staked,
    returned,
    profit,
    won,
    lost: count('lost'),
    eachWay: count('each_way'),
    roi: staked > 0 ? (profit / staked) * 100 : null,
    winRate: bets.length ? (won / bets.length) * 100 : null,
    averageStake: bets.length ? staked / bets.length : null,
    best: pickBy(bets, (a, b) => profitPence(a) > profitPence(b), (b) => profitPence(b) > 0),
    worst: pickBy(bets, (a, b) => profitPence(a) < profitPence(b), (b) => profitPence(b) < 0),
  }
}

const pickBy = (bets, better, allowed) => bets.filter(allowed).reduce((top, b) => (!top || better(b, top) ? b : top), null)

export const monthOf = (date) => date.slice(0, 7)
export const monthName = (month) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))

export function nextMonth(month, step = 1) {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + step)
  return d.toISOString().slice(0, 7)
}

// Newest first, from the month the tracker started.
export function monthsSince(today) {
  const out = []
  for (let m = monthOf(START_DATE); m <= monthOf(today); m = nextMonth(m)) out.unshift(m)
  return out
}

const lastDay = (month) => addDays(`${nextMonth(month)}-01`, -1)

// The days a period covers, never past today. `period` is 'all' or '2026-12'.
export function periodRange(period, today) {
  if (period === 'all') return [START_DATE, today]
  const end = lastDay(period)
  return [`${period}-01`, end < today ? end : today]
}

// Newest first, the order the history list and form guide use.
export const newestFirst = (a, b) => b.bet_date.localeCompare(a.bet_date) || (b.created_at ?? '').localeCompare(a.created_at ?? '')

function byDay(bets) {
  const days = new Map()
  for (const b of bets) {
    const day = days.get(b.bet_date) ?? { profit: 0, count: 0 }
    day.profit += profitPence(b)
    day.count += 1
    days.set(b.bet_date, day)
  }
  return days
}

// Bets already in newestFirst order, split into one group per day.
export function groupByDay(bets) {
  const groups = []
  for (const bet of bets) {
    if (groups.at(-1)?.date !== bet.bet_date) groups.push({ date: bet.bet_date, bets: [] })
    groups.at(-1).bets.push(bet)
  }
  return groups.map((g) => ({ ...g, profit: totalOf(g.bets, profitPence) }))
}

// Running profit, one point a day, from a starting point of £0.
export function runningProfit(bets, from, to) {
  const days = byDay(bets)
  let total = 0
  const points = datesFrom(from, to).map((date) => {
    const day = days.get(date)
    total += day?.profit ?? 0
    return { date, total: total / 100, day: day ? day.profit / 100 : null, count: day?.count ?? 0 }
  })
  return [{ date: 'start', total: 0, day: null, count: 0 }, ...points]
}

export function weeklyProfit(bets, from, to) {
  const days = byDay(bets)
  const weeks = new Map()
  for (const date of datesFrom(from, to)) {
    const monday = mondayOf(date)
    const week = weeks.get(monday) ?? { week: monday, profit: 0, count: 0 }
    week.profit += days.get(date)?.profit ?? 0
    week.count += days.get(date)?.count ?? 0
    weeks.set(monday, week)
  }
  return [...weeks.values()].map((w) => ({ ...w, profit: w.profit / 100 }))
}

// Six or fewer rows of seven, Monday first, blanks outside the month.
export function calendarWeeks(bets, month) {
  const days = byDay(bets)
  const first = `${month}-01`
  const last = lastDay(month)
  const weeks = []
  for (let monday = mondayOf(first); monday <= last; monday = addDays(monday, 7)) {
    weeks.push(datesFrom(monday, addDays(monday, 6)).map((date) => {
      if (monthOf(date) !== month) return null
      const day = days.get(date)
      return { date, profit: day ? day.profit / 100 : null, count: day?.count ?? 0 }
    }))
  }
  return weeks
}

// Every sport you've bet on, best first. A sport since removed from the
// dropdown still shows.
export function bySport(bets) {
  const names = [...new Set(bets.map((b) => b.sport))]
  return names
    .map((sport) => ({ sport, ...summarise(bets.filter((b) => b.sport === sport)) }))
    .sort((a, b) => b.profit - a.profit)
}
