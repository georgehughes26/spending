import { longDay, todayStr, weekday } from '../../lib/health/dates'
import { START_DATE, calendarWeeks, monthName, monthOf, nextMonth } from '../../lib/bets'
import { Panel } from '../greyhounds/ui'
import { countBets, plShort, plText } from './look'

// A day's square: a profit green, a loss red, level grey, no bets just the date.
const tone = (day) => {
  if (day.profit == null) return 'border-[#1A1D24] text-[#6E7584]'
  if (day.profit > 0) return 'border-[rgb(61_220_151/0.28)] bg-[rgb(61_220_151/0.10)] text-[#3DDC97]'
  if (day.profit < 0) return 'border-[rgb(255_122_122/0.30)] bg-[rgb(255_122_122/0.09)] text-[#FF7A7A]'
  return 'border-[#262A34] bg-[#171A21] text-[#C9CEDA]'
}

function Arrow({ label, disabled, onClick, path }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="gh-quiet flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#1E2129] text-[#9BA1AE] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-[#9BA1AE]"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  )
}

// One month, a square a day. onMonth: step through the months (All time only; a picked month stays put).
export default function CalendarCard({ bets, month, onMonth }) {
  const weeks = calendarWeeks(bets, month)
  const today = todayStr()
  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <div className="min-w-0">
          <h2 className="gh-display text-xl font-semibold">{monthName(month)}</h2>
          <p className="mt-1 text-[13px] text-[#9BA1AE]">Each day’s profit or loss.</p>
        </div>
        {onMonth && (
          <div className="ml-auto flex gap-1.5">
            <Arrow label="Month before" disabled={month <= monthOf(START_DATE)} onClick={() => onMonth(nextMonth(month, -1))} path="M12 5l-5 5 5 5" />
            <Arrow label="Month after" disabled={month >= monthOf(today)} onClick={() => onMonth(nextMonth(month))} path="M8 5l5 5-5 5" />
          </div>
        )}
      </div>
      <div className="grid grid-cols-7 gap-1 px-4 pb-4 sm:gap-1.5 md:px-6">
        {weeks[1].map((d) => (
          <div key={d.date} className="pb-1 text-center text-xs font-semibold text-[#6E7584]" aria-hidden="true">
            {weekday(d.date).slice(0, 2)}
          </div>
        ))}
        {weeks.flat().map((day, i) =>
          day ? (
            <div
              key={day.date}
              title={day.count ? `${longDay(day.date)}: ${plText(day.profit)} from ${countBets(day.count)}` : longDay(day.date)}
              className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-0.5 ${tone(day)} ${
                day.date === today ? 'ring-2 ring-[#8EA2FF]' : ''
              }`}
            >
              <span className="text-[11px] leading-tight">{Number(day.date.slice(8))}</span>
              {day.profit != null && (
                <span className="gh-num text-[10px] leading-tight font-semibold whitespace-nowrap sm:text-[11px]">{plShort(day.profit)}</span>
              )}
            </div>
          ) : (
            <div key={`blank-${i}`} />
          ),
        )}
      </div>
    </Panel>
  )
}
