import { Plate } from '../greyhounds/ui'
import { dayMonth } from '../../lib/health/dates'
import { Figure } from './Figure'
import { gbp } from './format'

// This pay month at a glance, on Money's sky-blue plate: spent so far against a normal month by now, and a strip
// with one cell per day of the pay month, the days gone filled in.
export default function MonthHero({ pace }) {
  const gap = pace.normalByNow == null ? null : pace.spent - pace.normalByNow
  const keptShare = pace.likelySaved != null && pace.income ? Math.round((pace.likelySaved / pace.income) * 100) : null
  return (
    <Plate className="p-5 sm:p-6">
      <h2 className="gh-display text-[26px] leading-none font-extrabold">This pay month</h2>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div className="min-w-0 flex-[1_1_320px]">
          <div className="text-[13px] font-semibold text-gh-muted">Spent so far</div>
          <div className="gh-figure mt-1 text-[72px] leading-[0.95] sm:text-[96px]">{gbp(pace.spent)}</div>
          <div className="mt-2 text-sm font-semibold">
            {gap == null ? (
              <span className="text-gh-muted">Not enough past months to compare with yet.</span>
            ) : (
              <>
                <span className="gh-num mr-2 rounded-md bg-gh-ink px-2 py-0.5 text-[13px] font-bold text-area-money">
                  {gap <= 0 ? '−' : '+'}
                  {gbp(Math.abs(gap))}
                </span>
                {gap <= 0 ? 'less' : 'more'} than a normal month by now
              </>
            )}
          </div>
          <div className="mt-4 grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${pace.days}, minmax(0, 1fr))` }} aria-hidden="true">
            {Array.from({ length: pace.days }, (_, i) => (
              <span key={i} className={`h-2.5 rounded-[2px] ${i < pace.day ? 'bg-gh-ink' : 'bg-gh-ink/18'}`} />
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-xs text-gh-muted">
            <span>{dayMonth(pace.start)}</span>
            <span>Day {pace.day} of {pace.days} · plus {gbp(pace.fixed)} fixed costs</span>
            <span>{dayMonth(pace.end)}</span>
          </div>
        </div>
        <dl className="grid w-full grid-cols-2 gap-x-8 gap-y-4 border-t border-gh-divider pt-5 sm:grid-cols-3 lg:w-auto lg:border-t-0 lg:pt-0">
          <Figure label="Likely spending" value={pace.projected == null ? '—' : gbp(pace.projected)} note={pace.normal == null ? null : `A normal month is ${gbp(pace.normal)}`} />
          <Figure label="Likely saved" value={pace.likelySaved == null ? '—' : gbp(pace.likelySaved)} note={keptShare == null ? 'Needs your pay entered' : `${keptShare}% of ${gbp(pace.income)} pay`} />
          <Figure label="Payday" value={`${pace.daysLeft} day${pace.daysLeft === 1 ? '' : 's'}`} note={dayMonth(pace.payday)} />
        </dl>
      </div>
    </Plate>
  )
}
