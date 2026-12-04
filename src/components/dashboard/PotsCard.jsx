import { Link } from 'react-router-dom'
import Card from '../Card'
import { Note } from '../health/parts'
import { gbp, monthLong, signedGbp } from './format'

function Status({ pot }) {
  if (pot.done) return <span className="text-neon-green">Target reached</span>
  if (!pot.target) return <span className="text-zinc-400">No target set</span>
  if (!pot.plan) return null
  const by = monthLong(pot.plan.by)
  return pot.plan.onTrack
    ? <span className="text-neon-green">On track for {by}</span>
    : <span className="text-neon-yellow">Needs {gbp(pot.plan.need)} a month to reach {gbp(pot.target)} by {by}. You put in about {gbp(pot.plan.monthly)}.</span>
}

// Each pot: balance, target progress, and since the start how much you put
// in against how much it changed by itself.
export default function PotsCard({ pots }) {
  const since = pots[0]?.since
  return (
    <Card title="Your pots" className="h-full" action={<Link to="/settings" className="text-sm font-medium text-neon-green hover:underline">Edit</Link>}>
      <Note>
        "Other changes" is growth, losses, and money moved that wasn't entered{since ? `, since ${monthLong(since)}` : ''}.
        {pots.some((p) => p.target && !p.done && !p.plan) && ' Add target dates in Settings to see if each pot is on track.'}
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
            <div className="mt-1 text-xs text-zinc-400">
              {p.lastMonth != null && <>{signedGbp(p.lastMonth)} last month · </>}
              Put in {gbp(p.putIn)} · Other changes {signedGbp(p.other)}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}
