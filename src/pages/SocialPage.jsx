import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAuth } from '../context/AuthContext'
import { useSocial } from '../hooks/useSocial'
import { socialSummary } from '../lib/social'
import { MainButton, SmallButton } from '../components/bets/parts'
import Card from '../components/Card'
import SocialPlate from '../components/social/SocialPlate'
import PlatformsCard from '../components/social/PlatformsCard'
import RewardsCard from '../components/social/RewardsCard'
import VideosCard from '../components/social/VideosCard'
import TikTokModal from '../components/social/TikTokModal'

function Frame({ children }) {
  return (
    <div className="min-h-svh">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">{children}</div>
    </div>
  )
}

const Heading = () => <h2 className="gh-display text-[44px] leading-[0.95] font-extrabold sm:text-[52px]">Social</h2>

// Everything the page shows, from useSocial's data and actions.
export function SocialView({ social, now }) {
  const { posts, checks, accounts, sync, loading, error, notSetUp } = social
  const [typing, setTyping] = useState(undefined) // undefined: closed; null: no video picked; else a video's key
  const [refreshing, setRefreshing] = useState(false)
  const [refreshNote, setRefreshNote] = useState(null)

  const summary = useMemo(() => socialSummary({ posts, checks, accounts, sync, now }), [posts, checks, accounts, sync, now])

  const refresh = async () => {
    setRefreshing(true)
    setRefreshNote(null)
    // Loading can be too quick to see, so it looks like nothing happened.
    const [changed] = await Promise.all([social.refresh(), new Promise((done) => setTimeout(done, 600))])
    setRefreshing(false)
    if (changed != null) setRefreshNote(changed ? 'New numbers loaded.' : 'Nothing new since the last update.')
  }

  if (loading) {
    return (
      <Frame>
        <Heading />
        <p className="text-sm text-gh-muted">Loading…</p>
      </Frame>
    )
  }

  if (notSetUp) {
    return (
      <Frame>
        <Heading />
        <Card title="Not set up yet">
          <p className="max-w-[65ch] text-[13px] text-gh-muted">
            Run supabase/migration_social.sql in the Supabase SQL Editor, then follow social-sync/README.md to bring in
            YouTube and Instagram.
          </p>
        </Card>
      </Frame>
    )
  }

  return (
    <Frame>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Heading />
          <p className="mt-1.5 text-gh-muted">@footysketched on TikTok, YouTube and Instagram</p>
          <p role="status" className={refreshNote ? 'mt-1.5 text-[13px] text-gh-soft' : ''}>{refreshNote}</p>
        </div>
        <div className="flex gap-2">
          <SmallButton className="min-h-10" onClick={refresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</SmallButton>
          <MainButton onClick={() => setTyping(null)}>Add TikTok numbers</MainButton>
        </div>
      </header>

      {error && <p className="text-[13px] text-gh-red">Couldn&rsquo;t load: {error}</p>}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5">
          <SocialPlate summary={summary} />
          <VideosCard videos={summary.videos} onTikTok={setTyping} />
        </div>
        <aside className="flex min-w-0 flex-col gap-5" aria-label="Platforms and Creator Rewards">
          <PlatformsCard platforms={summary.platforms} now={now} />
          <RewardsCard rewards={summary.rewards} />
        </aside>
      </div>

      <AnimatePresence>
        {typing !== undefined && (
          <TikTokModal
            videos={summary.videos}
            start={typing}
            followers={summary.rewards.followers}
            onSave={social.saveTikTok}
            onClose={() => setTyping(undefined)}
          />
        )}
      </AnimatePresence>
    </Frame>
  )
}

export default function SocialPage() {
  const { user } = useAuth()
  const social = useSocial(user?.id)
  // The time moves on by itself, so "12 min ago" and which videos are a day old stay right.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60 * 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => setNow(Date.now()), [social.posts, social.checks])
  return <SocialView social={social} now={now} />
}
