import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const REFRESH_MS = 5 * 60 * 1000
const PAGE = 1000
const DAY = 24 * 3600e3

const EMPTY = { posts: [], checks: [], accounts: [], sync: [] }

async function read(query) {
  const { data, error } = await query
  if (error) {
    const err = new Error(error.message)
    err.code = error.code
    throw err
  }
  return data
}

// Every row a query matches, a page at a time (Supabase sends at most 1,000 at once).
async function readAll(make) {
  const out = []
  for (;;) {
    const rows = await read(make().range(out.length, out.length + PAGE - 1))
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

// The tables aren't there yet: migration_social.sql hasn't been run.
const missingTables = (err) => err?.code === '42P01' || err?.code === 'PGRST205' || /social_\w+.*(does not exist|schema cache)/i.test(err?.message ?? '')

// Everything on the Social tab. Reloads every 5 minutes and when you come back to the page, so the hourly
// YouTube and Instagram numbers appear by themselves.
export function useSocial(userId) {
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notSetUp, setNotSetUp] = useState(false)
  const lastLoaded = useRef(null)

  // Says whether anything was different this time (null if it couldn't load).
  const refresh = useCallback(async () => {
    if (!userId) return null
    const mine = (table, columns = '*') => supabase.from(table).select(columns).eq('user_id', userId)
    // Only the checks the tab compares: TikTok's (typed in, so few), the last 31 days (views in the last 24 hours,
    // and the 30 days Creator Rewards counts), and each video's around 24 hours and 7 days old.
    const since = new Date(Date.now() - 31 * DAY).toISOString()
    const compared = `platform.eq.tiktok,checked_at.gte."${since}",and(age_h.gte.18,age_h.lte.30),and(age_h.gte.144,age_h.lte.192)`
    try {
      const [posts, checks, accounts, sync] = await Promise.all([
        readAll(() => mine('social_posts').order('posted_at').order('platform').order('post_id')),
        readAll(() => mine('social_post_checks', 'platform, post_id, checked_at, views').or(compared)
          .order('checked_at').order('platform').order('post_id')),
        // Each platform's latest followers (TikTok's can be weeks old, behind the hourly ones of the others).
        Promise.all(['tiktok', 'youtube', 'instagram'].map((p) => read(mine('social_account_checks').eq('platform', p)
          .order('checked_at', { ascending: false }).limit(1)))).then((rows) => rows.flat()),
        read(mine('social_sync')),
      ])
      setData({ posts, checks, accounts, sync })
      setError(null)
      setNotSetUp(false)
      const loaded = JSON.stringify([posts, checks, accounts, sync])
      const changed = loaded !== lastLoaded.current
      lastLoaded.current = loaded
      return changed
    } catch (err) {
      if (missingTables(err)) setNotSetUp(true)
      else setError(err.message)
      return null
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    const onVisible = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  // TikTok's numbers, typed in against a video (its key, 'YYYY-MM-DD'). Saves the latest numbers, adds them to the
  // video's history, and the followers to the account's. Empty fields are left as they were.
  const saveTikTok = useCallback(async ({ key, postedAt, title, numbers, followers }) => {
    const stamp = new Date().toISOString()
    if (Object.values(numbers).some((v) => v != null)) {
      const post = { user_id: userId, platform: 'tiktok', post_id: key, posted_at: new Date(postedAt).toISOString(), read_at: stamp }
      if (title) post.title = title
      for (const [k, v] of Object.entries(numbers)) if (v != null) post[k] = v
      await read(supabase.from('social_posts').upsert(post, { onConflict: 'user_id,platform,post_id' }))
      const check = {
        user_id: userId, platform: 'tiktok', post_id: key, checked_at: stamp,
        age_h: Math.max(0, Math.round(((Date.parse(stamp) - postedAt) / 3600e3) * 100) / 100),
      }
      for (const k of ['views', 'likes', 'comments', 'shares', 'saves', 'avg_watch_s']) check[k] = numbers[k] ?? null
      await read(supabase.from('social_post_checks').insert(check))
    }
    if (followers != null) {
      await read(supabase.from('social_account_checks').insert({ user_id: userId, platform: 'tiktok', checked_at: stamp, followers }))
    }
    await refresh()
  }, [userId, refresh])

  return { ...data, loading, error, notSetUp, refresh, saveTikTok }
}
