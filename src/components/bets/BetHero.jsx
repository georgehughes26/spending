import { dayMonth, weekday } from '../../lib/health/dates'
import { C, Panel, PillButton, Segmented } from '../greyhounds/ui'
import { LineChart } from '../horses/ui'
import { countBets, gbp, plText } from './look'

const MONTH_CHIPS = 3
const shortMonth = (m) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
const longMonth = (m) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
const dayName = (d) => `${weekday(d)} ${dayMonth(d)}`

// Up to six labels, evenly spread across the points.
function spread(n, labelAt) {
  if (n <= 1) return []
  const k = Math.min(n, 6)
  return Array.from({ length: k }, (_, j) => labelAt(Math.round((j * (n - 1)) / (k - 1))))
}

// The period: All time and the latest months as a switch, older months in a list beside it.
function PeriodPicker({ months, period, onPeriod }) {
  const recent = months.slice(0, MONTH_CHIPS)
  const older = months.slice(MONTH_CHIPS)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Segmented
        small
        label="Period"
        value={period}
        onChange={onPeriod}
        items={[{ value: 'all', label: 'All time' }, ...recent.map((m) => ({ value: m, label: shortMonth(m) }))]}
      />
      {older.length > 0 && (
        <select
          aria-label="An earlier month"
          value={older.includes(period) ? period : ''}
          onChange={(e) => e.target.value && onPeriod(e.target.value)}
          className={`min-h-9 cursor-pointer rounded-lg border bg-transparent px-2.5 text-[13px] font-semibold outline-none [color-scheme:dark] ${
            older.includes(period) ? 'border-[#3A3F4C] bg-[#1A1D24] text-[#E8EAF0]' : 'border-[#1E2129] text-[#9BA1AE]'
          }`}
        >
          <option value="">Earlier</option>
          {older.map((m) => <option key={m} value={m}>{longMonth(m)}</option>)}
        </select>
      )}
    </div>
  )
}

// The headline: the filters, one big number, how it was made, and the running total day by day.
// points: runningProfit()'s, a £0 start then one a day. pending: every bet still waiting on a result.
export default function BetHero({ summary, points, period, onPeriod, months, sport, onSport, sports, pendingStaked, pendingCount }) {
  const { profit, staked, returned, roi, won, bets } = summary
  const caption = `Profit and loss ${period === 'all' ? 'since 1 December 2026' : `in ${longMonth(period)}`}${sport === 'all' ? '' : ` · ${sport}`}`
  const labels = points.map((p) => (p.date === 'start' ? 'Start' : `${dayName(p.date)} · ${p.count ? `${plText(p.day)} from ${countBets(p.count)}` : 'no bets'}`))
  const xLabels = spread(points.length, (i) => (i === 0 ? 'Start' : dayMonth(points[i].date)))
  const stats = [
    ['Bets', bets],
    ['Won', bets ? `${won} of ${bets}` : '—'],
    ['Staked', gbp(staked)],
    ['Returned', gbp(returned)],
    ['Per £100 staked', plText(roi)],
  ]

  return (
    <Panel className="flex flex-[999_1_640px] flex-col p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker months={months} period={period} onPeriod={onPeriod} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sport">
          {['all', ...sports].map((s) => (
            <PillButton key={s} on={s === sport} onClick={() => onSport(s)}>
              {s === 'all' ? 'All sports' : s}
            </PillButton>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <div className="text-[13px] text-[#9BA1AE]">{caption}</div>
        <div
          className="gh-num mt-1.5 text-[44px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[56px]"
          style={{ color: bets === 0 || profit === 0 ? C.text : profit > 0 ? C.green : C.red }}
        >
          {plText(profit)}
        </div>
        {pendingCount > 0 && (
          <div className="mt-1.5 text-xs text-[#9BA1AE]">
            {pendingCount === 1 ? 'One pending bet' : `${pendingCount} pending bets`} (<span className="gh-num">{gbp(pendingStaked)}</span> staked)
            {pendingCount === 1 ? ' isn’t' : ' aren’t'} in this until settled.
          </div>
        )}
        <dl className="mt-5 grid grid-cols-2 gap-x-7 gap-y-4 sm:flex sm:flex-wrap">
          {stats.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-[#9BA1AE]">{k}</dt>
              <dd className="gh-num mt-1 truncate text-xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {bets === 0 ? (
        <p className="mt-6 border-t border-[#1A1D24] pt-5 text-sm text-[#9BA1AE]">No settled bets match these filters.</p>
      ) : (
        <LineChart
          lines={[{ name: 'Total', values: points.map((p) => p.total) }]}
          labels={labels}
          xLabels={xLabels}
          grow
          after=" total"
          label={`Running profit: ${plText(profit)} after ${countBets(bets)}`}
        />
      )}
    </Panel>
  )
}
