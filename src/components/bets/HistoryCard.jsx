import { useState } from 'react'
import Card from '../Card'
import CardAddButton from '../CardAddButton'
import { dayMonth, weekday } from '../../lib/health/dates'
import { groupByDay, money, oddsOf, profitOf, resultOf, signed, units } from '../../lib/bets'
import { GhostButton } from '../health/parts'
import { TINT } from './betTheme'

const PAGE = 20

const profitColor = (v) => (v > 0 ? 'text-neon-green' : v < 0 ? 'text-neon-red' : 'text-zinc-200')

// Whole days only, so a day's total always matches the bets under it.
function daysToShow(days, limit) {
  let count = 0
  return days.filter((day) => {
    const fits = count < limit
    count += day.bets.length
    return fits
  })
}

function BetRow({ bet, onEdit }) {
  const odds = oddsOf(bet)
  return (
    <li className="flex items-center gap-3 py-2.5 text-sm">
      <span className={`flex h-8 min-w-21 shrink-0 items-center justify-center rounded-md border px-2 font-semibold whitespace-nowrap tabular-nums ${TINT[bet.result] ?? TINT.none}`}>
        <span className="sr-only">{resultOf(bet).label} </span>{signed(profitOf(bet))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium break-words text-zinc-100">{bet.name}</span>
        <span className="block text-xs text-zinc-400">
          {bet.sport} · {money(bet.stake)} staked, {money(bet.returns)} back
        </span>
      </span>
      {odds && (
        <span className="shrink-0 text-right">
          <span className="block font-semibold text-zinc-100 tabular-nums">{odds}</span>
          <span className="block text-xs text-zinc-400">{bet.result === 'each_way' ? 'EW odds' : 'odds'}</span>
        </span>
      )}
      <button type="button" aria-label={`Edit ${bet.name}`} onClick={() => onEdit(bet)} className="min-h-9 shrink-0 cursor-pointer text-xs font-medium hover:underline text-neon-green">
        Edit
      </button>
    </li>
  )
}

export default function HistoryCard({ bets, onAdd, onEdit }) {
  const [shown, setShown] = useState(PAGE)
  const days = groupByDay(bets)
  const visible = daysToShow(days, shown)
  return (
    <Card title="Settled bets" action={<CardAddButton label="Add bet" onClick={onAdd} />}>
      {visible.map((day) => (
        <section key={day.date} className="mt-4 border-t-2 border-white/25 pt-3 first-of-type:mt-0 first-of-type:border-t-0 first-of-type:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <h3 className="font-semibold text-zinc-100">
              {weekday(day.date)} {dayMonth(day.date)}
              <span className="ml-2 font-normal text-zinc-400">{day.bets.length} bet{day.bets.length === 1 ? '' : 's'}</span>
            </h3>
            <span className={`font-semibold tabular-nums ${profitColor(day.profit)}`}>{signed(day.profit)} · {units(day.profit)}</span>
          </div>
          <ul className="mt-1 divide-y divide-white/10">
            {day.bets.map((bet) => <BetRow key={bet.id} bet={bet} onEdit={onEdit} />)}
          </ul>
        </section>
      ))}
      {visible.length < days.length && <div className="mt-4"><GhostButton onClick={() => setShown((n) => n + PAGE)}>Show more</GhostButton></div>}
    </Card>
  )
}
