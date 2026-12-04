import { formatGBP } from '../../utils/format'

export const gbp = (v) => formatGBP(Math.round(Number(v) || 0))
export const signedGbp = (v) => formatGBP(Math.round(Number(v) || 0), { showSign: true })
export const monthShort = (month) => new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`))
export const monthName = (month) => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`))
export const monthLong = (month) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`))

export const heroClass = '!border-neon-green/40 bg-gradient-to-br from-neon-green/25 to-neon-green/5 !shadow-[0_16px_40px_-12px_rgba(0,230,118,0.25)]'

// "March 2027": the month n months after a date.
export function monthsOn(date, n) {
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)
}
