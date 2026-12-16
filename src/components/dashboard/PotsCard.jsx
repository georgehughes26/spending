import { Link } from 'react-router-dom'
import Card from '../Card'
import { Note } from '../health/parts'
import { gbp, monthLong, monthName, monthsOn, signedGbp } from './format'

// When it reaches its target if it keeps changing at its average rate.
function Estimate({ pot }) {
  if (!pot.eta) return null
  if (pot.eta.never) {
    return <span className="text-gh-amber">Not getting closer to {gbp(pot.target)}: {pot.perMonth < 0 ? `down ${gbp(-pot.perMonth)}` : 'no change'} a month on average</span>
  }
  const { months, from } = pot.eta
  const when = months <= 36 ? `around ${monthsOn(from, months)}` : `in about ${Math.round(months / 12)} years`
  return <span className="text-gh-soft">At {signedGbp(pot.perMonth)} a month, you'll reach {gbp(pot.target)} {when}</span>
}

function Status({ pot }) {
  if (pot.done) return <span className="text-gh-green">Target reached</span>
  if (!pot.target) return <span className="text-gh-muted">No target set</span>
  if (!pot.plan) return null
  const by = monthLong(pot.plan.by)
  return pot.plan.onTrack
    ? <span className="text-gh-green">On track for {by}</span>
    : <span className="text-gh-amber">Needs {gbp(pot.plan.need)} a month to reach {gbp(pot.target)} by {by}. You put in about {gbp(pot.plan.monthly)}.</span>
}

// Each pot: balance, target progress, and last month's contribution against
// how much else it changed by.
export default function PotsCard({ pots }) {
  return (
    <Card title="Your pots" className="h-full" action={<Link to="/settings" className="gh-quiet flex min-h-9 items-center rounded-full border border-gh-edge px-3.5 text-[13px] font-semibold text-gh-muted">Edit</Link>}>
      <Note>
        "Other changes" is how much a pot changed in the month apart from what you put in: growth, losses, and money moved that wasn't entered.
        {' Target estimates use how much each pot has gone up or down a month, on average, over its last 6 months.'}
      </Note>
      <ul className="flex flex-col divide-y divide-gh-divider">
        {pots.map((p) => (
          <li key={p.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-gh-ink">
                {p.name} <span className="ml-1.5 rounded-full border border-gh-edge px-2 py-0.5 align-[1px] text-[11px] font-medium text-gh-muted">{p.source ?? 'By hand'}</span>
              </span>
              <span className="gh-num text-lg font-semibold text-gh-ink">{gbp(p.current)}</span>
            </div>
            {p.target != null && (
              <div className="mt-2 flex items-center gap-3">
                <div className="h-1.5 flex-1 rounded-[3px] bg-gh-line" role="img" aria-label={`${Math.round(p.progress * 100)}% of ${gbp(p.target)}`}>
                  <div className={`h-full rounded-[3px] ${p.done ? 'bg-gh-green' : 'bg-gh-accent'}`} style={{ width: `${p.progress * 100}%` }} />
                </div>
                <span className="gh-num shrink-0 text-xs text-gh-muted">{Math.round(p.progress * 100)}% of {gbp(p.target)}</span>
              </div>
            )}
            {(p.done || p.plan) && <div className="mt-1 text-xs"><Status pot={p} /></div>}
            {!p.done && p.eta && <div className="mt-1 text-xs"><Estimate pot={p} /></div>}
            {p.last && (
              <div className="mt-1 text-xs text-gh-faint">
                {monthName(p.last.month)}: put in {gbp(p.last.putIn)} · Other changes {signedGbp(p.last.other)} · Total change {signedGbp(p.last.change)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
