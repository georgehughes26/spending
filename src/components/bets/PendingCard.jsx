import Card from '../Card'
import { dayMonth, weekday } from '../../lib/health/dates'
import { money, totalStaked } from '../../lib/bets'
import { GhostButton, Note, Strong } from '../health/parts'

// Always shows every pending bet, whatever the filters say, so none get forgotten.
export default function PendingCard({ bets, onSettle, onEdit }) {
  return (
    <Card title="Pending">
      <Note>
        {bets.length} bet{bets.length === 1 ? '' : 's'} waiting on a result, <Strong>{money(totalStaked(bets))}</Strong> staked. Not in your profit yet.
      </Note>
      <ul className="divide-y divide-white/10">
        {bets.map((bet) => (
          <li key={bet.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-zinc-100">{bet.name}</span>
              <span className="block text-xs text-zinc-400">
                {bet.sport} · {weekday(bet.bet_date)} {dayMonth(bet.bet_date)} · {money(bet.stake)} staked
              </span>
            </span>
            <button type="button" aria-label={`Edit ${bet.name}`} onClick={() => onEdit(bet)} className="min-h-11 shrink-0 cursor-pointer px-1 text-xs font-medium hover:underline text-emerald-400">
              Edit
            </button>
            <GhostButton aria-label={`Settle ${bet.name}`} onClick={() => onSettle(bet)}>Settle</GhostButton>
          </li>
        ))}
      </ul>
    </Card>
  )
}
