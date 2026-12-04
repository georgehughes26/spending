// Sorting payments into spending categories. Pure functions, no database.
import { dayMonth, weekday } from '../health/dates.js'

export const NOT_SPENDING = ''

const pence = (v) => Math.round((Number(v) || 0) * 100)

// The same shop can show up as "AMAZON* BB61J64R4" one day and "AMAZON* 2X9..."
// the next, so the code after a * is dropped when it has numbers in it.
export function merchantKey(name) {
  let s = String(name).toLowerCase()
  const star = s.indexOf('*')
  if (star >= 3 && /\d/.test(s.slice(star))) s = s.slice(0, star)
  return s.replace(/[^a-z&' ]+/g, ' ').replace(/\s+/g, ' ').trim() || String(name).toLowerCase().trim()
}

// The category this shop was last sorted as: a name, NOT_SPENDING, or undefined.
export function suggestionFor(payment, rules) {
  return rules.find((r) => r.merchant_key === merchantKey(payment.merchant))?.category
}

export const countedOf = (payment) => (payment.parts ?? []).reduce((t, p) => t + pence(p.amount), 0) / 100

// The weekly bucket a date falls in, from the month's payday weeks.
export const bucketFor = (date, buckets) => buckets.find((b) => b.weekStart <= date && date <= b.weekEnd)

// Each week's spending by category, worked out from its sorted payments.
// Only weeks with at least one sorted payment are included: the others keep
// whatever was typed in.
export function weekSpendingFromPayments(payments, buckets, categories) {
  const weeks = {}
  for (const p of payments) {
    if (p.status !== 'sorted') continue
    const bucket = bucketFor(p.date, buckets)
    if (!bucket) continue
    const week = (weeks[bucket.weekStart] ??= Object.fromEntries(categories.map((c) => [c, 0])))
    for (const part of p.parts ?? []) week[part.category] = (pence(week[part.category]) + pence(part.amount)) / 100
  }
  return weeks
}

// One change to save: the whole payment into one category, or "not spending".
export function sortAs(payment, category) {
  const key = merchantKey(payment.merchant)
  if (category === NOT_SPENDING) return { id: payment.id, date: payment.date, status: 'ignored', parts: [], rule: { merchant_key: key, category } }
  return { id: payment.id, date: payment.date, status: 'sorted', parts: [{ category, amount: Number(payment.amount) }], rule: { merchant_key: key, category } }
}

// "Sun 29 Nov · 19:29", in UK time.
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })
export const paidTime = (p) => clock.format(new Date(p.paid_at))
export const paidWhen = (p) => `${weekday(p.date)} ${dayMonth(p.date)} · ${paidTime(p)}`
