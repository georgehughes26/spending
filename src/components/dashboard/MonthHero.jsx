import { Panel } from '../greyhounds/ui'
import { dayMonth } from '../../lib/health/dates'
import { Figure } from './Figure'
import { gbp } from './format'

// This pay month at a glance: spent so far, against a normal month by now.
// Under a normal month is green, over it red.
export default function MonthHero({ pace }) {
  const gap = pace.normalByNow == null ? null : pace.spent - pace.normalByNow
  const keptShare = pace.likelySaved != null && pace.income ? Math.round((pace.likelySaved / pace.income) * 100) : null
  return (
    <Panel className="p-5 sm:p-6">
      <h2 className="gh-display text-xl font-semibold">This pay month</h2>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div className="min-w-0">
          <div className="text-[13px] text-gh-muted">Spent so far</div>
          <div className="gh-num mt-1.5 text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] text-gh-ink sm:text-[52px]">{gbp(pace.spent)}</div>
          <div className={`mt-2 text-sm ${gap == null ? 'text-gh-muted' : gap <= 0 ? 'text-gh-green' : 'text-gh-red'}`}>
            {gap == null
              ? 'Not enough past months to compare with yet.'
              : <><span aria-hidden="true">{gap <= 0 ? '▼' : '▲'}</span> <span className="gh-num">{gbp(Math.abs(gap))}</span> {gap <= 0 ? 'less' : 'more'} than a normal month by now</>}
          </div>
          <div className="mt-1 text-xs text-gh-faint">
            {dayMonth(pace.start)} to {dayMonth(pace.end)} · day {pace.day} of {pace.days} · plus {gbp(pace.fixed)} fixed costs
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-4 border-t border-gh-divider pt-5 sm:grid-cols-3 sm:border-t-0 sm:pt-0">
          <Figure label="Likely spending" value={pace.projected == null ? '—' : gbp(pace.projected)} note={pace.normal == null ? null : `A normal month is ${gbp(pace.normal)}`} />
          <Figure label="Likely saved" value={pace.likelySaved == null ? '—' : gbp(pace.likelySaved)} note={keptShare == null ? 'Needs your pay entered' : `${keptShare}% of ${gbp(pace.income)} pay`} />
          <Figure label="Payday" value={`${pace.daysLeft} day${pace.daysLeft === 1 ? '' : 's'}`} note={dayMonth(pace.payday)} />
        </dl>
      </div>
    </Panel>
  )
}
