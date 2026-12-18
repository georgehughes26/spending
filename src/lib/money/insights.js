// The sums behind the dashboard. Pure functions: no database, no React.
// Months are 'YYYY-MM-01' strings, dates 'YYYY-MM-DD'. Spending is "variable"
// spending: everything except the fixed costs.
import { addDays, datesFrom, daysBetween } from '../health/dates.js'
import { computeWeekBuckets, lastDayOfMonth } from '../../utils/weeks.js'
import { merchantKey } from '../payments/sorting.js'

export const FIXED = 'Fixed Monthly Costs'
const num = (v) => Number(v) || 0
const round2 = (n) => Math.round(n * 100) / 100
const total = (obj) => Object.values(obj ?? {}).reduce((t, v) => t + num(v), 0)
const average = (list) => (list.length ? list.reduce((t, v) => t + v, 0) / list.length : null)
const monthOf = (date) => `${date.slice(0, 7)}-01`

function nextMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

function prevMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, '0')}-01`
}

// The same day one month on, or the month's last day if it's shorter.
function oneMonthOn(date) {
  const target = nextMonth(monthOf(date))
  const last = lastDayOfMonth(target.slice(0, 7))
  const day = `${target.slice(0, 8)}${date.slice(8)}`
  return day > last ? last : day
}

// A saved month's own payday dates, or else its calendar month.
export function periodOf(entry) {
  return {
    month: entry.month,
    start: entry.period_start ?? entry.month,
    end: entry.period_end ?? lastDayOfMonth(entry.month.slice(0, 7)),
    entry,
  }
}

// The payday dates a month uses when it has none of its own: the day after
// the month before's payday, up to a month later. Or the calendar month.
export function defaultPeriod(entries, month) {
  const before = entries.find((e) => e.month === prevMonth(month))
  if (!before?.period_end) return { start: month, end: lastDayOfMonth(month.slice(0, 7)) }
  const start = addDays(before.period_end, 1)
  return { start, end: addDays(oneMonthOn(start), -1) }
}

// The month a date belongs to: the saved month whose payday dates cover it,
// or a month without its own dates whose default dates do. Null when it falls
// between two months' payday dates.
export function monthForDate(entries, date) {
  const covering = entries.find((e) => e.period_start && e.period_end && e.period_start <= date && date <= e.period_end)
  if (covering) return covering.month
  const month = monthOf(date)
  return [prevMonth(month), month, nextMonth(month)].find((m) => {
    const entry = entries.find((e) => e.month === m)
    if (entry?.period_start && entry?.period_end) return false
    const p = defaultPeriod(entries, m)
    return p.start <= date && date <= p.end
  }) ?? null
}

// The pay month today falls in, or the one named.
export function payPeriod(entries, today, named = null) {
  const month = named ?? monthForDate(entries, today) ?? monthOf(today)
  const entry = entries.find((e) => e.month === month) ?? null
  const fallback = defaultPeriod(entries, month)
  return { month, start: entry?.period_start ?? fallback.start, end: entry?.period_end ?? fallback.end, entry }
}

// Variable spending by category for each month: from its weeks when it has
// any, otherwise from what the month itself says.
export function variableByMonth(entries, weeks) {
  const months = {}
  for (const w of weeks) {
    const m = (months[w.month] ??= {})
    for (const [c, v] of Object.entries(w.spending ?? {})) if (c !== FIXED) m[c] = (m[c] ?? 0) + num(v)
  }
  for (const e of entries) {
    if (months[e.month]) continue
    const m = Object.fromEntries(Object.entries(e.spending ?? {}).filter(([c]) => c !== FIXED).map(([c, v]) => [c, num(v)]))
    if (total(m) > 0) months[e.month] = m
  }
  return months
}

// The months before this one that had spending in, newest last.
function pastMonths(byMonth, month, count) {
  return Object.keys(byMonth).filter((m) => m < month && total(byMonth[m]) > 0).sort().slice(-count)
}

// A usual month's variable spending: the last 3 finished months, worked out per day that has spending in, so a week you
// haven't filled in doesn't make you look cheaper. Null until there's a finished month.
export function usualSpending({ entries, weeks, period, count = 3 }) {
  const byMonth = variableByMonth(entries, weeks)
  const months = pastMonths(byMonth, period.month, count)
  if (!months.length) return null
  const daysIn = (start, end) => daysBetween(start, end) + 1
  const days = months.reduce((t, m) => {
    const filled = weeks.filter((w) => w.month === m && Object.entries(w.spending ?? {}).some(([c, v]) => c !== FIXED && num(v)))
    if (filled.length) return t + filled.reduce((n, w) => n + daysIn(w.week_start, w.week_end), 0)
    const p = payPeriod(entries, m, m)
    return t + daysIn(p.start, p.end)
  }, 0)
  return round2((months.reduce((t, m) => t + total(byMonth[m]), 0) / days) * (365.25 / 12))
}

// What you've really put into these pots a month, on average, over the last 12 finished months you put anything in.
export function averagePutIn({ entries, potIds, period, count = 12 }) {
  const months = entries
    .filter((e) => e.month < period.month && total(e.goal_contributions) > 0)
    .slice(-count)
    .map((e) => ({ month: e.month, value: potIds.reduce((t, id) => t + num(e.goal_contributions[id]), 0) }))
  return months.length ? { amount: round2(average(months.map((m) => m.value))), since: months[0].month } : null
}

const counted = (p) => (p.parts ?? []).reduce((t, part) => t + num(part.amount), 0)

// This pay month so far, against a normal month (the last 3 averaged).
export function monthPace({ entries, weeks, period, today }) {
  const byMonth = variableByMonth(entries, weeks)
  const past = pastMonths(byMonth, period.month, 3)
  const normal = past.length ? average(past.map((m) => total(byMonth[m]))) : null
  const days = daysBetween(period.start, period.end) + 1
  const day = Math.min(days, Math.max(1, daysBetween(period.start, today) + 1))
  const spent = round2(total(byMonth[period.month]))
  const earlier = entries.filter((e) => e.month < period.month)
  const fixed = num(period.entry?.spending?.[FIXED] ?? earlier.at(-1)?.spending?.[FIXED])
  const income = num(period.entry?.income) || num(earlier.at(-1)?.income)
  const projected = normal == null ? null : spent + (normal / days) * (days - day)
  const daysLeft = days - day + 1
  return {
    start: period.start,
    end: period.end,
    payday: addDays(period.end, 1),
    day,
    days,
    daysLeft,
    spent,
    normal: normal == null ? null : round2(normal),
    normalMonths: past.length,
    normalByNow: normal == null ? null : round2((normal * day) / days),
    projected: projected == null ? null : round2(projected),
    fixed: round2(fixed),
    income: round2(income),
    likelySaved: projected == null || !income ? null : round2(income - fixed - projected),
  }
}

// Running total for each day of the pay month, and where a normal month
// would be. Weeks with sorted payments use the day each was paid; weeks
// typed in by hand count on their last day (or today, if not over yet).
export function paceSeries({ period, weeks, payments, normal, today }) {
  const days = daysBetween(period.start, period.end) + 1
  const rows = Object.fromEntries(weeks.filter((w) => w.month === period.month).map((w) => [w.week_start, w]))
  const daily = {}
  const add = (date, v) => (daily[date] = (daily[date] ?? 0) + v)
  for (const b of computeWeekBuckets(period.start, period.end)) {
    const paid = payments.filter((p) => p.status === 'sorted' && p.date >= b.weekStart && p.date <= b.weekEnd)
    if (paid.length) for (const p of paid) add(p.date, counted(p))
    else {
      const typed = total(Object.fromEntries(Object.entries(rows[b.weekStart]?.spending ?? {}).filter(([c]) => c !== FIXED)))
      if (typed) add(b.weekEnd < today ? b.weekEnd : today, typed)
    }
  }
  let run = 0
  return datesFrom(period.start, period.end).map((date, i) => {
    if (date <= today) run += daily[date] ?? 0
    return {
      date,
      spent: date <= today ? round2(run) : null,
      day: date <= today ? round2(daily[date] ?? 0) : null,
      normal: normal == null ? null : round2((normal * (i + 1)) / days),
    }
  })
}

// Each category over the last 6 months, against its average.
export function categoryTrends({ entries, weeks, period, categories = [], count = 6 }) {
  const byMonth = variableByMonth(entries, weeks)
  const months = [...new Set([...Object.keys(byMonth), period.month])].filter((m) => m <= period.month).sort().slice(-count)
  const complete = months.filter((m) => m < period.month && total(byMonth[m]) > 0)
  const names = [...new Set([...categories, ...months.flatMap((m) => Object.keys(byMonth[m] ?? {}))])]
  const rows = names
    .map((name) => ({
      name,
      months: months.map((m) => ({ month: m, value: round2(byMonth[m]?.[name] ?? 0), current: m === period.month })),
      average: complete.length ? round2(average(complete.map((m) => byMonth[m]?.[name] ?? 0))) : null,
      now: round2(byMonth[period.month]?.[name] ?? 0),
    }))
    .filter((r) => r.months.some((m) => m.value !== 0))
    .sort((a, b) => (b.average ?? b.now) - (a.average ?? a.now))
  const allAverage = complete.length ? average(complete.map((m) => total(byMonth[m]))) : null
  return { months, rows, allAverage: allAverage == null ? null : round2(allAverage) }
}

// The share of each month's pay that wasn't spent, for finished months.
export function savingsRates(entries, period, count = 6) {
  return entries
    .filter((e) => e.month < period.month && num(e.income) > 0 && total(e.spending) > 0)
    .slice(-count)
    .map((e) => {
      const income = num(e.income)
      const spent = total(e.spending)
      return { month: e.month, income: round2(income), spent: round2(spent), saved: round2(income - spent), rate: Math.round(((income - spent) / income) * 1000) / 10 }
    })
}

// Each month's total spending, fixed costs included: the finished months and
// this one so far.
export function spendingMonths(entries, period, count = 6) {
  const rows = entries
    .filter((e) => e.month <= period.month && total(e.spending) > 0)
    .map((e) => {
      const spent = total(e.spending)
      const fixed = num(e.spending?.[FIXED])
      const income = num(e.income)
      return { month: e.month, spent: round2(spent), fixed: round2(fixed), other: round2(spent - fixed), income: round2(income), share: income ? Math.round((spent / income) * 100) : null, current: e.month === period.month }
    })
    .slice(-count)
  const finished = rows.filter((r) => !r.current)
  const top = finished.reduce((b, r) => (!b || r.spent > b.spent ? r : b), null)
  return { rows: rows.map((r) => ({ ...r, top: r === top })), average: finished.length ? round2(average(finished.map((r) => r.spent))) : null, top }
}

function latestBalance(entries, pot) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const v = entries[i].account_balances?.[pot.id]
    if (v != null) return { value: num(v), index: i }
  }
  return { value: num(pot.starting_balance), index: -1 }
}

// Pots, the Monzo current account and debts, now and month by month.
export function netWorth({ entries, pots, liveBalances = [], liabilities = [] }) {
  const linked = new Set(pots.map((p) => p.live_source).filter(Boolean))
  const accounts = liveBalances
    .filter((b) => b.source === 'monzo' && !String(b.account).startsWith('pot_') && !linked.has(`monzo:${b.account}`))
    .map((b) => ({ label: b.name, value: round2(num(b.balance)) }))
  const potRows = pots.map((p) => ({ label: p.name, value: round2(latestBalance(entries, p).value) }))
  const owed = liabilities.filter((l) => num(l.value)).map((l) => ({ label: l.label, value: round2(num(l.value)) }))
  const running = Object.fromEntries(pots.map((p) => [p.id, num(p.starting_balance)]))
  const history = entries.map((e) => {
    for (const p of pots) if (e.account_balances?.[p.id] != null) running[p.id] = num(e.account_balances[p.id])
    return { month: e.month, value: round2(Object.values(running).reduce((t, v) => t + v, 0)) }
  })
  const savings = potRows.reduce((t, r) => t + r.value, 0)
  const cash = accounts.reduce((t, r) => t + r.value, 0)
  const debt = owed.reduce((t, r) => t + r.value, 0)
  const last = history.at(-1)?.value
  const before = history.at(-2)?.value
  return {
    total: round2(savings + cash - debt),
    savings: round2(savings),
    pots: potRows,
    accounts,
    owed,
    history,
    change: last == null || before == null ? null : round2(last - before),
  }
}

// Months from one date to another, at least 1.
const monthsUntil = (from, to) => Math.max(1, (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)))

// The last finished month with a balance in: what you put in, and how much
// else the pot changed by (its change from the balance before, less what you
// put in). The month still going is left out, as its contributions are only
// entered at the end. Null until there are two balances to compare.
function lastFinished(entries, pot, month) {
  const done = month ? entries.filter((e) => e.month < month) : entries
  const { value, index } = latestBalance(done, pot)
  if (index < 0) return null
  const before = latestBalance(done.slice(0, index), pot)
  if (before.index < 0 && pot.starting_balance == null) return null
  const putIn = done.slice(before.index + 1, index + 1).reduce((t, e) => t + num(e.goal_contributions?.[pot.id]), 0)
  return { month: done[index].month, putIn: round2(putIn), other: round2(value - before.value - putIn), change: round2(value - before.value) }
}

// Each pot: balance, target, whether it's on track, when it'll reach its
// target, and the last finished month's contribution and other changes.
// `month` is the pay month going on now.
export function potDetails({ entries, pots, today, month }) {
  const label = { monzo: 'Monzo', t212: 'Trading 212' }
  return pots.map((pot) => {
    const { value: current } = latestBalance(entries, pot)
    const recent = entries.map((e) => num(e.goal_contributions?.[pot.id])).filter((v) => v > 0).slice(-3)
    const monthly = average(recent)
    const target = pot.target == null ? null : num(pot.target)
    let plan = null
    if (target && current < target && pot.target_date) {
      const need = (target - current) / monthsUntil(today, pot.target_date)
      plan = { need: round2(need), monthly: monthly == null ? 0 : round2(monthly), onTrack: (monthly ?? 0) >= need, by: pot.target_date }
    }
    // Average change a month over its last 6 entered months, up or down.
    const points = entries.filter((e) => e.account_balances?.[pot.id] != null).slice(-7)
    const span = points.length > 1 ? monthsUntil(points[0].month, points.at(-1).month) : 0
    const perMonth = span ? (num(points.at(-1).account_balances[pot.id]) - num(points[0].account_balances[pot.id])) / span : null
    let eta = null
    if (target && current < target && perMonth != null) {
      eta = perMonth > 0
        ? { months: Math.ceil((target - current) / perMonth), from: today }
        : { never: true }
    }
    return {
      id: pot.id,
      name: pot.name,
      percentage: num(pot.percentage),
      perMonth: perMonth == null ? null : round2(perMonth),
      eta,
      source: pot.live_source ? label[pot.live_source.split(':')[0]] ?? 'Bank' : null,
      current: round2(current),
      target,
      progress: target ? Math.min(1, Math.max(0, current / target)) : null,
      done: target != null && current >= target,
      plan,
      last: lastFinished(entries, pot, month),
      monthly: monthly == null ? null : round2(monthly),
    }
  })
}

// Biggest shops and payments this pay month, from sorted payments.
export function whereItWent(payments, count = 5) {
  const sorted = payments.filter((p) => p.status === 'sorted')
  const shops = new Map()
  for (const p of sorted) {
    const key = merchantKey(p.merchant)
    const shop = shops.get(key) ?? { name: p.merchant, total: 0, count: 0 }
    shop.total += counted(p)
    shop.count += 1
    shops.set(key, shop)
  }
  return {
    sortedCount: sorted.length,
    shops: [...shops.values()].filter((s) => s.total > 0).sort((a, b) => b.total - a.total).slice(0, count).map((s) => ({ ...s, total: round2(s.total) })),
    biggest: sorted.map((p) => ({ ...p, counted: round2(counted(p)) })).filter((p) => p.counted > 0).sort((a, b) => b.counted - a.counted).slice(0, count),
  }
}
