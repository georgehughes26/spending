import Card from '../Card'
import { longDay, todayStr, weekday } from '../../lib/health/dates'
import { START_DATE, calendarWeeks, monthName, monthOf, nextMonth, signed } from '../../lib/bets'
import { formatGBP } from '../../utils/format'
import { Note } from '../health/parts'
import { TINT } from './betTheme'

const tone = (day) => {
  if (day.profit == null) return ' border-white/10 text-zinc-400'
  if (day.profit > 0) return TINT.won
  if (day.profit < 0) return TINT.lost
  return TINT.none
}

function Arrow({ label, disabled, onClick, path }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="-my-2 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-30 text-zinc-300 hover:bg-white/5"
    >
      <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
    </button>
  )
}

export default function CalendarCard({ bets, month, onMonth }) {
  const weeks = calendarWeeks(bets, month)
  const today = todayStr()
  return (
    <Card
      title={monthName(month)}
      className="h-full"
      action={onMonth && (
        <div className="flex">
          <Arrow label="Month before" disabled={month <= monthOf(START_DATE)} onClick={() => onMonth(nextMonth(month, -1))} path="M12 5l-5 5 5 5" />
          <Arrow label="Month after" disabled={month >= monthOf(today)} onClick={() => onMonth(nextMonth(month))} path="M8 5l5 5-5 5" />
        </div>
      )}
    >
      <Note>Each day's profit or loss.</Note>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {weeks[1].map((d) => <div key={d.date} className="text-center text-xs text-zinc-400">{weekday(d.date).slice(0, 2)}</div>)}
        {weeks.flat().map((day, i) => (day ? (
          <div
            key={day.date}
            title={day.count ? `${longDay(day.date)}: ${signed(day.profit)} from ${day.count} bet${day.count === 1 ? '' : 's'}` : longDay(day.date)}
            className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-0.5 ${tone(day)} ${day.date === today ? 'ring-2 ring-emerald-400' : ''}`}
          >
            <span className="text-[11px] leading-tight">{Number(day.date.slice(8))}</span>
            {day.profit != null && <span className="text-[11px] leading-tight font-semibold whitespace-nowrap">{formatGBP(Math.round(day.profit) || 0, { showSign: true })}</span>}
          </div>
        ) : <div key={`blank-${i}`} />))}
      </div>
    </Card>
  )
}
