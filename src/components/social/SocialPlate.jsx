import { Plate } from '../greyhounds/ui'
import { Figure } from '../dashboard/Figure'
import { count, dayName } from '../../lib/social'

// Each platform's share of the views, in navy tones on the plate. The order and tones stay fixed, so a
// platform keeps its look from day to day; the words below say which is which.
const TONE = { tiktok: 'bg-gh-ink', youtube: 'bg-gh-ink/55', instagram: 'bg-gh-ink/25' }

function Split({ platforms, total }) {
  const shown = platforms.filter((p) => p.views > 0)
  return (
    <div className="mt-5">
      <div className="flex h-2.5 gap-[3px] overflow-hidden rounded-[3px]" aria-hidden="true">
        {shown.map((p) => (
          <span key={p.key} className={`${TONE[p.key]} h-full rounded-[2px]`} style={{ flexGrow: p.views, flexBasis: 0, minWidth: 6 }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] font-semibold">
        {platforms.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-[3px] ${TONE[p.key]}`} />
            {p.name}
            <span className="gh-num text-gh-muted">
              {count(p.views ?? 0)}
              {total > 0 && p.views > 0 ? ` · ${Math.round((p.views / total) * 100)}%` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Footy Sketched at a glance, on Social's pink plate: every view so far, what came in over the last day, and
// where the views come from.
export default function SocialPlate({ summary }) {
  const { totalViews, lastDay, followers, videos, averageDay, dayCompared, platforms } = summary
  const latest = videos[0]
  return (
    <Plate className="p-5 sm:p-6">
      <h2 className="gh-display text-[26px] leading-none font-extrabold">Footy Sketched</h2>
      <div className="mt-4">
        <div className="text-[13px] font-semibold text-gh-muted">Views on all three</div>
        <div className="gh-figure mt-1 text-[64px] leading-[0.95] sm:text-[88px]">{count(totalViews ?? 0)}</div>
        <div className="mt-2 text-sm font-semibold">
          {lastDay == null ? (
            <span className="text-gh-muted">No videos in yet.</span>
          ) : (
            <>
              <span className="gh-num mr-2 rounded-md bg-gh-ink px-2 py-0.5 text-[13px] font-bold text-area-social">+{count(lastDay)}</span>
              in the last 24 hours
            </>
          )}
        </div>
        {totalViews > 0 && <Split platforms={platforms} total={totalViews} />}
      </div>
      <dl className="mt-6 grid grid-cols-3 gap-x-6 gap-y-4 border-t border-gh-divider pt-5">
        <Figure label="Followers" value={count(followers ?? 0)} note="All three" />
        <Figure label="Videos" value={count(videos.length)} note={latest ? `Latest ${dayName(latest.postedAt)}` : null} />
        <Figure
          label="At 24 hours"
          value={averageDay == null ? '—' : count(averageDay)}
          note={averageDay == null ? 'Once one is a day old' : `Average of ${dayCompared}`}
        />
      </dl>
    </Plate>
  )
}
