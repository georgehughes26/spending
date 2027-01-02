import Card from '../Card'
import ProgressBar from '../ProgressBar'
import { REWARDS, count } from '../../lib/social'

function Goal({ label, value, goal, note }) {
  const reached = value != null && value >= goal
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-gh-soft">{label}</span>
        <span className="gh-num text-gh-muted">
          {value == null ? (
            'Not typed in yet'
          ) : (
            <>
              <span className="font-semibold text-gh-ink">{count(value)}</span> of {count(goal)}
              {reached && <span className="ml-1.5 font-semibold text-gh-green">Reached</span>}
            </>
          )}
        </span>
      </div>
      <ProgressBar value={value == null ? 0 : (value / goal) * 100} className="mt-2" />
      {note && <p className="mt-1.5 text-xs text-gh-faint">{note}</p>}
    </div>
  )
}

// How close TikTok is to paying: its followers and last 30 days' views against Creator Rewards' bar, and whether
// every video is over a minute, which it needs to count. Lengths come from YouTube, where the same video goes up.
export default function RewardsCard({ rewards }) {
  const { followers, views, checked, short } = rewards
  return (
    <Card title="Creator Rewards">
      <div className="flex flex-col gap-5">
        <Goal label="TikTok followers" value={followers} goal={REWARDS.followers} />
        <Goal label="Views in the last 30 days" value={views} goal={REWARDS.views} note={views == null ? null : 'From the TikTok numbers you type in'} />
        <div className="border-t border-gh-divider pt-4 text-[13px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-semibold text-gh-soft">Videos over a minute</span>
            <span className="gh-num text-gh-muted">
              {checked === 0 ? 'None checked yet' : <><span className="font-semibold text-gh-ink">{checked - short.length}</span> of {checked}</>}
            </span>
          </div>
          {short.length > 0 && (
            <p className="mt-1.5 text-gh-amber">
              Under a minute, so it won&rsquo;t count: {short.map((v) => v.title).join(', ')}
            </p>
          )}
        </div>
        <p className="text-xs text-gh-faint">It also needs you to be 18 or over, on a personal account, with original videos.</p>
      </div>
    </Card>
  )
}
