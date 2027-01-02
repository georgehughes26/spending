import { useState } from 'react'
import Card from '../Card'
import { Segmented } from '../greyhounds/ui'
import { SmallButton } from '../bets/parts'
import { NAME, PLATFORMS, REWARDS, clockTime, count, dayName, pct, ukDay, watch } from '../../lib/social'

const COMPARE = [
  { value: 'now', label: 'Now' },
  { value: 'day', label: '24 hours' },
  { value: 'week', label: '7 days' },
]
const FIRST = 14 // rows before "Show all"
// Wide screens: the video, a column per platform, and the total with its bar. Phones stack them.
const ROW = 'flex flex-wrap items-start gap-x-3 md:grid md:grid-cols-[minmax(0,1fr)_72px_72px_72px_148px] md:items-center md:gap-x-4'

// Each number a platform gives, and how it's shown. Posted and Views always show; the rest only when there's one.
const METRICS = [
  ['Posted', (p, v) => (ukDay(p.posted_at) === v.day ? clockTime(Date.parse(p.posted_at)) : `${dayName(Date.parse(p.posted_at))}, ${clockTime(Date.parse(p.posted_at))}`), 'posted_at'],
  ['Views', (p) => count(p.views), 'views'],
  ['Likes', (p) => count(p.likes), 'likes'],
  ['Comments', (p) => count(p.comments), 'comments'],
  ['Shares', (p) => count(p.shares), 'shares'],
  ['Saves', (p) => count(p.saves), 'saves'],
  ['Reach', (p) => count(p.reach), 'reach'],
  ['Average watch', (p) => watch(p.avg_watch_s), 'avg_watch_s'],
  ['Skipped in 3 seconds', (p) => pct(p.skip_rate), 'skip_rate'],
  ['Watched to the end', (p) => pct(p.full_watch_pct), 'full_watch_pct'],
  ['Length', (p) => watch(p.duration_s), 'duration_s'],
]
const ALWAYS = new Set(['posted_at', 'views'])

const shown = (v) => (v == null || v === 'new' ? '—' : count(v))

function Chevron({ open }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 text-gh-faint transition-transform duration-150 ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  )
}

function Total({ value, max }) {
  if (value === 'new') return <span className="text-[13px] text-gh-faint">Too new</span>
  if (value == null) return <span className="gh-num text-[15px] text-gh-faint">—</span>
  return (
    <span className="flex items-center gap-2.5">
      <span className="hidden h-1.5 flex-1 overflow-hidden rounded-[3px] bg-gh-line md:block" aria-hidden="true">
        <span className="block h-1.5 rounded-[3px] bg-gh-accent" style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%` }} />
      </span>
      <span className="gh-num min-w-[52px] text-right text-[15px] font-semibold text-gh-ink">{count(value)}</span>
    </span>
  )
}

// What each platform gave for one video, side by side.
function Details({ video, onTikTok }) {
  const posts = PLATFORMS.map(({ key }) => video.posts[key])
  const rows = METRICS.filter(([, , field]) => ALWAYS.has(field) || posts.some((p) => p?.[field] != null))
  const links = PLATFORMS.filter(({ key }) => video.posts[key]?.url)
  return (
    <div className="mb-3 rounded-xl border border-gh-line bg-gh-inset p-3.5 sm:p-4">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-xs text-gh-muted">
            <th className="pb-2 text-left font-semibold"><span className="sr-only">Number</span></th>
            {PLATFORMS.map(({ key, name }) => (
              <th key={key} className={`w-[72px] pb-2 text-right font-semibold sm:w-[88px] ${video.posts[key] ? '' : 'text-gh-faint'}`}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, show, field]) => (
            <tr key={field} className="border-t border-gh-divider">
              <th scope="row" className="py-2 pr-2 text-left font-normal text-gh-muted">{label}</th>
              {posts.map((p, i) => (
                <td key={PLATFORMS[i].key} className="gh-num py-2 text-right text-gh-soft">{p && p[field] != null ? show(p, video) : '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-gh-divider pt-3">
        <SmallButton tone="accent" onClick={() => onTikTok(video.key)}>
          {video.posts.tiktok ? 'Update TikTok numbers' : 'Add TikTok numbers'}
        </SmallButton>
        {links.map(({ key, name }) => (
          <a
            key={key}
            href={video.posts[key].url}
            target="_blank"
            rel="noreferrer"
            className="gh-quiet text-[13px] font-semibold text-gh-muted underline decoration-gh-edge underline-offset-4"
          >
            Open on {name}
          </a>
        ))}
      </div>
    </div>
  )
}

// Every video, newest first, with each platform's views and the total, compared now, at 24 hours or at 7 days
// (the same age, so older videos don't win just for being older).
export default function VideosCard({ videos, onTikTok }) {
  const [compare, setCompare] = useState('now')
  const [open, setOpen] = useState(null)
  const [all, setAll] = useState(false)

  const totals = videos.map((v) => v.values[compare].total).filter((t) => typeof t === 'number')
  const max = totals.length ? Math.max(...totals) : 0
  const best = totals.length > 1 && max > 0 ? max : null
  const list = all ? videos : videos.slice(0, FIRST)

  return (
    <Card
      title="Videos"
      action={videos.length > 0 && <Segmented small label="Compare at" items={COMPARE} value={compare} onChange={setCompare} />}
    >
      {videos.length === 0 ? (
        <p className="max-w-[60ch] text-[13px] text-gh-muted">
          No videos yet. YouTube&rsquo;s and Instagram&rsquo;s come in by themselves every hour once the job is set up
          (social-sync/README.md). TikTok&rsquo;s you type in with Add TikTok numbers.
        </p>
      ) : (
        <>
          <div className={`${ROW} hidden pb-2 text-xs font-semibold text-gh-faint md:grid`} aria-hidden="true">
            <span className="pl-6">Video</span>
            {PLATFORMS.map((p) => <span key={p.key} className="text-right">{p.name}</span>)}
            <span className="text-right">All three</span>
          </div>
          <ul>
            {list.map((v) => {
              const { by, total } = v.values[compare]
              const isOpen = open === v.key
              const short = v.durationS != null && v.durationS <= REWARDS.overSeconds
              return (
                <li key={v.key} className="border-t border-gh-divider">
                  <div className={`${ROW} gh-row -mx-2 rounded-lg px-2 py-3`}>
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : v.key)}
                      aria-expanded={isOpen}
                      className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left"
                    >
                      <Chevron open={isOpen} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-gh-ink">{v.title}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gh-faint">
                          <span>{dayName(v.postedAt)} · {clockTime(v.postedAt)}</span>
                          {best != null && total === best && (
                            <span className="rounded-full bg-gh-accent/14 px-2 py-[3px] font-semibold text-gh-accent-soft">Best</span>
                          )}
                          {short && <span className="font-semibold text-gh-amber">Under a minute</span>}
                        </span>
                      </span>
                    </button>
                    {PLATFORMS.map(({ key }) =>
                      key === 'tiktok' && !v.posts.tiktok ? (
                        <span key={key} className="hidden text-right md:block">
                          <button
                            type="button"
                            onClick={() => onTikTok(v.key)}
                            className="cursor-pointer rounded-md px-1.5 py-1 text-[13px] font-semibold text-gh-accent-soft underline decoration-gh-accent/40 underline-offset-4 hover:text-gh-ink"
                          >
                            Add
                          </button>
                        </span>
                      ) : (
                        <span key={key} className="gh-num hidden text-right text-sm text-gh-soft md:block">{shown(by[key])}</span>
                      ),
                    )}
                    <span className="shrink-0 md:block">
                      <Total value={total} max={max} />
                    </span>
                    <span className="mt-1.5 basis-full pl-6 text-xs text-gh-muted md:hidden">
                      {PLATFORMS.map(({ key }) => `${NAME[key]} ${shown(by[key])}`).join(' · ')}
                    </span>
                  </div>
                  {isOpen && <Details video={v} onTikTok={onTikTok} />}
                </li>
              )
            })}
          </ul>
          {videos.length > FIRST && (
            <SmallButton className="mt-3" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${videos.length}`}</SmallButton>
          )}
          {compare !== 'now' && (
            <p className="mt-3 text-xs text-gh-faint">TikTok&rsquo;s are worked out from the times you typed its numbers in.</p>
          )}
        </>
      )}
    </Card>
  )
}
