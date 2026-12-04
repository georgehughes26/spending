import Card from '../Card'
import { AnimatedNumber } from '../motion'
import { dayMonth } from '../../lib/health/dates'
import { Figure } from './Figure'
import { gbp, heroClass } from './format'

// This pay month at a glance: spent so far, against a normal month by now.
export default function MonthHero({ pace }) {
  const gap = pace.normalByNow == null ? null : pace.spent - pace.normalByNow
  const keptShare = pace.likelySaved != null && pace.income ? Math.round((pace.likelySaved / pace.income) * 100) : null
  return (
    <Card title="This pay month" className={heroClass} titleClassName="!text-neon-green">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-white/80">Spent so far</div>
          <AnimatedNumber value={pace.spent} className="block text-5xl font-bold tracking-tight text-white" />
          <div className="mt-1 text-sm text-white/90">
            {gap == null
              ? 'Not enough past months to compare with yet.'
              : `${gap <= 0 ? '▼' : '▲'} ${gbp(Math.abs(gap))} ${gap <= 0 ? 'less' : 'more'} than a normal month by now`}
          </div>
          <div className="text-xs text-white/80">
            {dayMonth(pace.start)} to {dayMonth(pace.end)} · day {pace.day} of {pace.days} · plus {gbp(pace.fixed)} fixed costs
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <Figure label="Likely spending" value={pace.projected == null ? '—' : gbp(pace.projected)} note={pace.normal == null ? null : `A normal month is ${gbp(pace.normal)}`} />
          <Figure label="Likely saved" value={pace.likelySaved == null ? '—' : gbp(pace.likelySaved)} note={keptShare == null ? 'Needs your pay entered' : `${keptShare}% of ${gbp(pace.income)} pay`} />
          <Figure label="Payday" value={`${pace.daysLeft} day${pace.daysLeft === 1 ? '' : 's'}`} note={dayMonth(pace.payday)} />
          <Figure label="To spend a day" value={pace.perDay == null ? '—' : gbp(pace.perDay)} note={pace.monzo == null ? 'Connect Monzo to see' : `${gbp(pace.monzo)} in Monzo`} />
        </div>
      </div>
    </Card>
  )
}
