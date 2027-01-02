// The Social tab's sums, from social_posts, social_post_checks and social_account_checks
// (supabase/migration_social.sql, filled by social-sync/sync.py, TikTok typed in on the tab).

export const PLATFORMS = [
  { key: 'tiktok', name: 'TikTok' },
  { key: 'youtube', name: 'YouTube' },
  { key: 'instagram', name: 'Instagram' },
]
export const NAME = Object.fromEntries(PLATFORMS.map((p) => [p.key, p.name]))

// TikTok's Creator Rewards: 10,000 followers, 100,000 views in the last 30 days, videos over a minute.
export const REWARDS = { followers: 10000, views: 100000, days: 30, overSeconds: 60 }

// The ages the Videos card compares at, in hours (null: the numbers now).
export const AGES = { now: null, day: 24, week: 168 }

const HOUR = 3600e3
const UK = 'Europe/London'
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: UK, year: 'numeric', month: '2-digit', day: '2-digit' })

// 'YYYY-MM-DD' of a time, in the UK.
export const ukDay = (t) => dayFormat.format(new Date(t))

const num = (v) => (v == null ? null : Number(v))
const postKey = (p) => `${p.platform}|${p.post_id}`

// The day's videos: the same video goes up on each platform on the same day, so posts are put together by their
// UK day. A second video on one platform that day becomes a second video (key 'YYYY-MM-DD#2'). TikTok's post_id
// is already the video's key, as it's typed in against one.
export function groupVideos(posts) {
  const sorted = [...posts].sort((a, b) => Date.parse(a.posted_at) - Date.parse(b.posted_at))
  const seen = new Map()
  const videos = new Map()
  for (const p of sorted) {
    let key = p.post_id
    if (p.platform !== 'tiktok') {
      const day = ukDay(p.posted_at)
      const n = (seen.get(`${day}|${p.platform}`) ?? 0) + 1
      seen.set(`${day}|${p.platform}`, n)
      key = n === 1 ? day : `${day}#${n}`
    }
    const v = videos.get(key) ?? { key, day: key.slice(0, 10), posts: {} }
    if (!v.posts[p.platform]) v.posts[p.platform] = p
    videos.set(key, v)
  }
  return [...videos.values()].map((v) => {
    const { youtube, instagram, tiktok } = v.posts
    const times = Object.values(v.posts).map((p) => Date.parse(p.posted_at))
    return {
      ...v,
      postedAt: Math.min(...times),
      title: youtube?.title || instagram?.title || tiktok?.title || 'Untitled',
      durationS: num(youtube?.duration_s),
    }
  })
}

// A post's views at time `t` (ms): straight lines between its readings, from 0 when it went up. null when
// there's no reading at or after `t` yet.
export function viewsAt(post, checks, t) {
  const posted = Date.parse(post.posted_at)
  if (t <= posted) return 0
  const points = [[posted, 0]]
  for (const c of checks ?? []) if (c.views != null) points.push([Date.parse(c.checked_at), Number(c.views)])
  if (post.read_at && post.views != null) points.push([Date.parse(post.read_at), Number(post.views)])
  points.sort((a, b) => a[0] - b[0])
  let prev = points[0]
  for (const p of points) {
    if (p[0] >= t) {
      if (p[0] === prev[0]) return p[1]
      return Math.round(prev[1] + ((p[1] - prev[1]) * (t - prev[0])) / (p[0] - prev[0]))
    }
    prev = p
  }
  return null
}

// How many views a post got since time `t`: its views now, less its views then.
function viewsSince(post, checks, t) {
  const now = num(post.views)
  if (now == null) return 0
  const then = viewsAt(post, checks, t)
  return then == null ? 0 : Math.max(0, now - then)
}

const sum = (values) => {
  const real = values.filter((v) => v != null)
  return real.length ? real.reduce((a, b) => a + b, 0) : null
}

// Everything the tab shows. `now` in ms.
export function socialSummary({ posts = [], checks = [], accounts = [], sync = [], now }) {
  const history = new Map()
  for (const c of checks) {
    const k = postKey(c)
    if (!history.has(k)) history.set(k, [])
    history.get(k).push(c)
  }
  const checksOf = (p) => history.get(postKey(p)) ?? []

  // A post's views at an age (hours), or now. 'new' when it isn't that old yet.
  const at = (p, age) => {
    if (age == null) return num(p.views)
    const t = Date.parse(p.posted_at) + age * HOUR
    return t > now ? 'new' : viewsAt(p, checksOf(p), t)
  }

  const videos = groupVideos(posts)
    .sort((a, b) => b.postedAt - a.postedAt)
    .map((v) => {
      const values = {}
      for (const [name, age] of Object.entries(AGES)) {
        const by = {}
        for (const { key } of PLATFORMS) by[key] = v.posts[key] ? at(v.posts[key], age) : null
        const real = Object.values(by).filter((x) => x !== 'new')
        const tooNew = age != null && v.postedAt + age * HOUR > now
        values[name] = { by, total: tooNew ? 'new' : sum(real) }
      }
      return { ...v, values }
    })

  const latest = {}
  for (const a of [...accounts].sort((x, y) => Date.parse(y.checked_at) - Date.parse(x.checked_at))) {
    if (!latest[a.platform]) latest[a.platform] = a
  }
  const runs = Object.fromEntries(sync.map((s) => [s.platform, s]))

  const platforms = PLATFORMS.map(({ key, name }) => {
    const mine = posts.filter((p) => p.platform === key)
    const typed = key === 'tiktok' ? Math.max(0, ...mine.map((p) => Date.parse(p.read_at) || 0), Date.parse(latest.tiktok?.checked_at) || 0) : 0
    return {
      key,
      name,
      videos: mine.length,
      views: sum(mine.map((p) => num(p.views))),
      followers: num(latest[key]?.followers),
      updatedAt: key === 'tiktok' ? typed || null : Date.parse(runs[key]?.ok_at) || null,
      problem: runs[key]?.problem ?? null,
    }
  })

  const totalViews = sum(platforms.map((p) => p.views))
  const dayAgo = now - 24 * HOUR
  const lastDay = posts.length ? posts.reduce((a, p) => a + viewsSince(p, checksOf(p), dayAgo), 0) : null

  const old = videos.filter((v) => v.values.day.total != null && v.values.day.total !== 'new')
  const averageDay = old.length ? Math.round(old.reduce((a, v) => a + v.values.day.total, 0) / old.length) : null

  const monthAgo = now - REWARDS.days * 24 * HOUR
  const tiktok = posts.filter((p) => p.platform === 'tiktok')
  return {
    videos,
    platforms,
    totalViews,
    lastDay,
    followers: sum(platforms.map((p) => p.followers)),
    averageDay,
    dayCompared: old.length,
    rewards: {
      followers: num(latest.tiktok?.followers),
      views: tiktok.length ? tiktok.reduce((a, p) => a + viewsSince(p, checksOf(p), monthAgo), 0) : null,
      checked: videos.filter((v) => v.durationS != null).length,
      short: videos.filter((v) => v.durationS != null && v.durationS <= REWARDS.overSeconds),
    },
  }
}

// ---- words and numbers

const whole = new Intl.NumberFormat('en-GB')
export const count = (n) => (n == null ? '—' : whole.format(n))

const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: UK, weekday: 'short', day: 'numeric', month: 'short' })
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: UK, hour: 'numeric', minute: '2-digit', hour12: true })

// 'Sat 2 Jan'
export const dayName = (t) => dateFormat.format(new Date(t))

// '6pm', '9:08pm'
export const clockTime = (t) => timeFormat.format(new Date(t)).replace(':00', '').replace(' ', '')

// '12 min ago', '3 h ago', 'Fri 1 Jan'
export function ago(t, now) {
  if (!t) return null
  const mins = Math.round((now - t) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`
  return dayName(t)
}

// '16.5 s' / '1 min 4 s'
export function watch(seconds) {
  if (seconds == null) return '—'
  const s = Number(seconds)
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}\u00a0s`
  return `${Math.floor(s / 60)}\u00a0min ${Math.round(s % 60)}\u00a0s`
}

// Instagram's skip rate and TikTok's watched-to-the-end, both percentages: '41%'.
export const pct = (v) => (v == null ? '—' : `${Math.round(Number(v))}%`)

// A UK day ('YYYY-MM-DD') and clock time ('18:00') -> ms, allowing for British Summer Time.
export function ukTime(day, hhmm) {
  const [y, m, d] = day.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  const zone = new Intl.DateTimeFormat('en-GB', { timeZone: UK, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(guess)).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT'
  const hours = Number(zone.match(/GMT([+-]\d+)/)?.[1] ?? 0)
  return guess - hours * HOUR
}

const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: UK, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// ms -> the UK clock time, '18:00', for a time field.
export const ukClock = (t) => clockFormat.format(new Date(t))
