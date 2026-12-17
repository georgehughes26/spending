import { dayMonth, weekday } from '../../lib/health/dates'
import { totalStaked } from '../../lib/bets'
import { CardLabel } from '../greyhounds/ui'
import { SmallButton } from './parts'
import { countBets, gbp } from './look'

// Every pending bet, whatever the filters say, so none get forgotten. In the dogs' Next bet card's colours.
export default function PendingCard({ bets, onSettle, onEdit }) {
  return (
    <section aria-label="Pending" className="gh-plate rounded-2xl p-[22px]">
      <CardLabel tone="accent" as="h2">Pending</CardLabel>
      {bets.length === 0 ? (
        <p className="mt-3 text-base font-semibold">
          Nothing waiting on a result.
          <span className="mt-1 block text-[13px] font-normal text-gh-muted">Add a bet as pending and it waits here until you settle it.</span>
        </p>
      ) : (
        <>
          <div className="gh-figure mt-2 text-[64px] leading-[0.95]">{gbp(totalStaked(bets))}</div>
          <p className="mt-1 text-[13px] text-gh-muted">staked on {countBets(bets.length)} waiting on a result. Not in your profit yet.</p>
          <ul className="mt-4 border-t border-gh-line">
            {bets.map((bet) => (
              <li key={bet.id} className="border-t border-[rgb(42_49_80/0.6)] py-3 first:border-t-0">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{bet.name}</span>
                  <span className="gh-num shrink-0 font-semibold">{gbp(bet.stake)}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-[13px] text-gh-muted">
                    {bet.sport} · {weekday(bet.bet_date)} {dayMonth(bet.bet_date)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Edit ${bet.name}`}
                    onClick={() => onEdit(bet)}
                    className="gh-quiet min-h-9 shrink-0 cursor-pointer px-1.5 text-[13px] font-semibold text-gh-muted"
                  >
                    Edit
                  </button>
                  <SmallButton tone="accent" aria-label={`Settle ${bet.name}`} onClick={() => onSettle(bet)}>Settle</SmallButton>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
