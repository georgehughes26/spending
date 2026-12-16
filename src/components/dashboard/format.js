import { formatGBP } from '../../utils/format'

export const gbp = (v) => formatGBP(Math.round(Number(v) || 0))
export const signedGbp = (v) => formatGBP(Math.round(Number(v) || 0), { showSign: true })
export const monthShort = (month) => new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`))
export const monthName = (month) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`))
export const monthLong = (month) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`))

// "March 2027": the month n months after a date.
export function monthsOn(date, n) {
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)
}
