import { Link } from 'react-router-dom'
import Card from '../Card'
import { Note } from '../health/parts'
import { gbp, monthLong, monthName, monthsOn, signedGbp } from './format'

// When it reaches its target if it keeps changing at its average rate.
function Estimate({ pot }) {
  if (!pot.eta) return null
  if (pot.eta.never) {
    return <span className="text-neon-yellow">Not getting closer to {gbp(pot.target)}: {pot.perMonth < 0 ? `down ${gbp(-pot.perMonth)}` : 'no change'} a month on average</span>
  }
  const { months, from } = pot.eta
  const when = months <= 36 ? `around ${monthsOn(from, months)}` : `in about ${Math.round(months / 12)} years`
  return <span className="text-zinc-300">At {signedGbp(pot.perMonth)} a month, you'll reach {gbp(pot.target)} {when}</span>
}

function Status({ pot }) {
  if (pot.done) return <span className="text-neon-green">Target reached</span>
  if (!pot.target) return <span className="text-zinc-400">No target set</span>
  if (!pot.plan) return null
  const by = monthLong(pot.plan.by)
  return pot.plan.onTrack
    ? <span className="text-neon-green">On track for {by}</span>
    : <span className="text-neon-yellow">Needs {gbp(pot.plan.need)} a month to reach {gbp(pot.target)} by {by}. You put in about {gbp(pot.plan.monthly)}.</span>
}

// Each pot: balance, target progress, and last month's contribution against
// how much else it changed by.
export default function PotsCard({ pots }) {
  return (
    <Card title="Your pots" className="h-full" action={<Link to="/settings" className="text-sm font-medium text-neon-green hover:underline">Edit</Link>}>
      <Note>
        "Other changes" is how much a pot changed in the month apart from what you put in: growth, losses, and money moved that wasn't entered.
        {' Target estimates use how much each pot has gone up or down a month, on average, over its last 6 months.'}
      </Note>
      <ul className="flex flex-col gap-5">
        {pots.map((p) => (
          <li key={p.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium text-zinc-100">
                {p.name} <span className="ml-1 rounded-md border border-white/15 px-1.5 py-0.5 text-xs font-normal text-zinc-400">{p.source ?? 'By hand'}</span>
              </span>
              <span className="text-lg font-semibold text-zinc-100 tabular-nums">{gbp(p.current)}</span>
            </div>
            {p.target != null && (
              <div className="mt-1.5 flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-white/5" role="img" aria-label={`${Math.round(p.progress * 100)}% of ${gbp(p.target)}`}>
                  <div className="h-full rounded-full bg-neon-green" style={{ width: `${p.progress * 100}%` }} />
                </div>
                <span className="shrink-0 text-xs text-zinc-400">{Math.round(p.progress * 100)}% of {gbp(p.target)}</span>
              </div>
            )}
            {(p.done || p.plan) && <div className="mt-1 text-xs"><Status pot={p} /></div>}
            {!p.done && p.eta && <div className="mt-1 text-xs"><Estimate pot={p} /></div>}
            {p.last && (
              <div className="mt-1 text-xs text-zinc-400">
                {monthName(p.last.month)}: put in {gbp(p.last.putIn)} · Other changes {signedGbp(p.last.other)} · Total change {signedGbp(p.last.change)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}
