// Dates are plain 'YYYY-MM-DD' strings, worked out in UTC so the clocks
// changing can't shift a day. "Today" is the one thing read from local time.
export function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)

export const isWeekend = (date) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())

export function mondayOf(date) {
  const day = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
  return addDays(date, -day)
}

export function datesFrom(start, end) {
  const out = []
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d)
  return out
}

export const weekDates = (monday) => datesFrom(monday, addDays(monday, 6))

const fmt = (options) => {
  const f = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' })
  return (date) => f.format(new Date(`${date}T00:00:00Z`))
}
export const dayMonth = fmt({ day: 'numeric', month: 'short' })
export const weekday = fmt({ weekday: 'short' })
export const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' })
