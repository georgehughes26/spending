// "just now", "5 min ago", "3 h ago", "2 days ago".
export function ago(time) {
  if (!time) return null
  const mins = Math.round((Date.now() - Date.parse(time)) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`
  return `${Math.floor(mins / 1440)} days ago`
}

// Older than this and something's probably stopped. The sync runs every 30 minutes.
export const isStale = (time, hours = 2) => !time || Date.now() - Date.parse(time) > hours * 3600000

// ['A', 'B', 'C'] -> "A, B and C"
export const listText = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
