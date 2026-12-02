import { useState } from 'react'
import Card from '../Card'
import CardAddButton from '../CardAddButton'
import { dayMonth, weekday } from '../../lib/health/dates'
import { money, profitOf, signed } from '../../lib/bets'
import { GhostButton } from '../health/parts'
import { ResultBadge } from './BreakdownCards'

const PAGE = 20

export default function HistoryCard({ bets, onAdd, onEdit }) {
  const [shown, setShown] = useState(PAGE)
  return (
    <Card title="All bets" action={<CardAddButton label="Add bet" onClick={onAdd} />}>
      <ul className="divide-y divide-zinc-200 dark:divide-white/10">
        {bets.slice(0, shown).map((bet) => (
          <li key={bet.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="shrink-0"><ResultBadge bet={bet} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">{bet.name}</span>
              <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                {bet.sport} · {weekday(bet.bet_date)} {dayMonth(bet.bet_date)} · {money(bet.stake)} staked, {money(bet.returns)} back
              </span>
            </span>
            <span className="shrink-0 font-semibold whitespace-nowrap text-zinc-900 dark:text-zinc-100">{signed(profitOf(bet))}</span>
            <button type="button" aria-label={`Edit ${bet.name}`} onClick={() => onEdit(bet)} className="min-h-9 shrink-0 cursor-pointer text-xs font-medium text-pink-700 hover:underline dark:text-emerald-400">
              Edit
            </button>
          </li>
        ))}
      </ul>
      {bets.length > shown && <div className="mt-4"><GhostButton onClick={() => setShown((n) => n + PAGE)}>Show more</GhostButton></div>}
    </Card>
  )
}
