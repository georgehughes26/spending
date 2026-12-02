import Card from '../Card'
import { longDay, todayStr, weekday } from '../../lib/health/dates'
import { START_DATE, calendarWeeks, monthName, monthOf, nextMonth, signed } from '../../lib/bets'
import { formatGBP } from '../../utils/format'
import { Note } from '../health/parts'

const tone = (day) => {
  if (day.profit == null) return 'border-zinc-200 text-zinc-500 dark:border-white/10 dark:text-zinc-400'
  if (day.profit > 0) return 'border-pink-300 bg-pink-100 text-pink-900 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-200'
  if (day.profit < 0) return 'border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-200'
  return 'border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-white/15 dark:bg-white/10 dark:text-zinc-200'
}

function Arrow({ label, disabled, onClick, path }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="-my-2 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-30 dark:text-zinc-300 dark:hover:bg-white/5"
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
        {weeks[1].map((d) => <div key={d.date} className="text-center text-xs text-zinc-500 dark:text-zinc-400">{weekday(d.date).slice(0, 2)}</div>)}
        {weeks.flat().map((day, i) => (day ? (
          <div
            key={day.date}
            title={day.count ? `${longDay(day.date)}: ${signed(day.profit)} from ${day.count} bet${day.count === 1 ? '' : 's'}` : longDay(day.date)}
            className={`flex min-h-12 flex-col items-center justify-center rounded-lg border px-0.5 ${tone(day)} ${day.date === today ? 'ring-2 ring-pink-600 dark:ring-emerald-400' : ''}`}
          >
            <span className="text-[11px] leading-tight">{Number(day.date.slice(8))}</span>
            {day.profit != null && <span className="text-[11px] leading-tight font-semibold whitespace-nowrap">{formatGBP(Math.round(day.profit) || 0, { showSign: true })}</span>}
          </div>
        ) : <div key={`blank-${i}`} />))}
      </div>
    </Card>
  )
}
