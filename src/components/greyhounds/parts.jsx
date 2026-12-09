import { TRAP, TINT } from './ghTheme'
import { outcome, shortDay, signed } from '../../lib/greyhounds'
import { weekday } from '../../lib/health/dates'

// A trap number in its racing colours, then the dog's name.
export function Dog({ trap, name, muted = false }) {
  if (!trap) return <span className="text-zinc-500">—</span>
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span
        aria-label={`Trap ${trap}`}
        className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[4px] px-1 text-xs font-bold tabular-nums ${TRAP[trap] ?? 'bg-white/10 text-zinc-100'}`}
      >
        {trap === 6 ? <span className="rounded-[3px] bg-white px-[3px] leading-4">6</span> : trap}
      </span>
      {name && <span className={`truncate ${muted ? 'text-zinc-300' : 'text-zinc-100'}`}>{name}</span>}
    </span>
  )
}

// Won +£4.50, Lost −£1.00, To run, Skipped and so on.
export function ResultBadge({ race, now }) {
  const r = outcome(race, now)
  const priceToCome = r.tone === 'won' && !race.winner_sp
  return (
    <span className={`inline-flex h-7 shrink-0 items-center justify-center rounded-md border px-2 text-xs font-semibold whitespace-nowrap tabular-nums ${TINT[r.tone]}`}>
      {r.label}
      {r.pl != null && !priceToCome && <span className="ml-1">{signed(r.pl)}</span>}
    </span>
  )
}

export function Figure({ label, value, note, large = false }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-white/80">{label}</div>
      <div className={`${large ? 'text-2xl' : 'text-lg'} font-semibold text-white tabular-nums`}>{value}</div>
      {note && <div className="text-xs text-white/80">{note}</div>}
    </div>
  )
}

// Grows right from the middle for a profit and left for a loss, like the Bet Tracker's sports.
export function SplitBar({ value, biggest, won, lost, label }) {
  const half = biggest > 0 ? (Math.min(Math.abs(value ?? 0), biggest) / biggest) * 50 : 0
  return (
    <div className="relative mt-1.5 h-3 rounded-md bg-white/5" role="img" aria-label={label}>
      <div
        className={`absolute inset-y-0 ${value < 0 ? 'rounded-l-md' : 'rounded-r-md'}`}
        style={{ width: `${half}%`, left: value < 0 ? `${50 - half}%` : '50%', background: value < 0 ? lost : won }}
      />
      <div className="absolute -inset-y-0.5 left-1/2 w-px bg-zinc-500" />
    </div>
  )
}

// ‹ day › for the picks and bets lists. days is newest first.
export function DayPicker({ day, days, onDay }) {
  const i = days.indexOf(day)
  const step = 'flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-lg text-zinc-300 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-30'
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={step} aria-label="Day before" disabled={i < 0 || i >= days.length - 1} onClick={() => onDay(days[i + 1])}>‹</button>
      <select
        aria-label="Day"
        value={day ?? ''}
        onChange={(e) => onDay(e.target.value)}
        className="min-h-9 cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2 text-sm text-zinc-100 outline-none focus:border-neon-green"
      >
        {days.map((d) => <option key={d} value={d}>{weekday(d)} {shortDay(d)}</option>)}
      </select>
      <button type="button" className={step} aria-label="Day after" disabled={i <= 0} onClick={() => onDay(days[i - 1])}>›</button>
    </div>
  )
}

// Marks the betting rule (BET_RULE) wherever it shows: it hasn't been proven yet.
export function TrialBadge({ children = 'On trial', className = '' }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-md border border-neon-yellow/40 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-neon-yellow ${className}`}>
      {children}
    </span>
  )
}
