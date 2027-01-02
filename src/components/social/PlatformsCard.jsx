import Card from '../Card'
import { ago, count } from '../../lib/social'

// One row per platform: its followers and views, and when they last came in, or what's stopping them.
export default function PlatformsCard({ platforms, now }) {
  return (
    <Card title="Platforms">
      <ul>
        {platforms.map((p) => {
          const when = ago(p.updatedAt, now)
          const status = p.key === 'tiktok' ? (when ? `Typed in ${when}` : 'Not typed in yet') : when ? `Updated ${when}` : null
          return (
            <li key={p.key} className="border-t border-gh-divider py-3 first:border-t-0 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-gh-ink">{p.name}</div>
                  {status && !p.problem && <div className="mt-0.5 text-xs text-gh-faint">{status}</div>}
                </div>
                <dl className="flex shrink-0 gap-5 text-right">
                  <div>
                    <dt className="text-xs text-gh-muted">Followers</dt>
                    <dd className="gh-num mt-0.5 text-[15px] font-semibold text-gh-ink">{count(p.followers)}</dd>
                  </div>
                  <div className="min-w-[52px]">
                    <dt className="text-xs text-gh-muted">Views</dt>
                    <dd className="gh-num mt-0.5 text-[15px] font-semibold text-gh-ink">{count(p.views)}</dd>
                  </div>
                </dl>
              </div>
              {p.problem && <p className="mt-1.5 text-[13px] text-gh-amber">{p.problem}</p>}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
