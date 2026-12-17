import { useState } from 'react'
import { dayMonth, weekday } from '../../lib/health/dates'
import { groupByDay, oddsOf, profitOf } from '../../lib/bets'
import { ColumnHeads, Panel, StatusPill } from '../greyhounds/ui'
import { SmallButton } from './parts'
import { RESULT_PILL, countBets, gbp, plText, plTone } from './look'

const PAGE = 20

// Whole days only, so a day's total always matches the bets under it.
function daysToShow(days, limit) {
  let count = 0
  return days.filter((day) => {
    const fits = count < limit
    count += day.bets.length
    return fits
  })
}

// A settled bet. The whole row opens it to edit.
function BetRow({ bet, onEdit }) {
  const odds = oddsOf(bet)
  const oddsText = odds && (bet.result === 'each_way' ? `${odds} EW` : odds)
  const pill = RESULT_PILL[bet.result] ?? { tone: 'run', text: bet.result }
  const profit = profitOf(bet)
  return (
    <button
      type="button"
      onClick={() => onEdit(bet)}
      className="gh-row flex w-full cursor-pointer items-center gap-3 border-t border-gh-divider px-4 py-3 text-left md:gap-4 md:px-6"
    >
      <span className="w-[52px] shrink-0 md:w-[64px]">
        <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-[15px] font-semibold break-words">{bet.name}</span>
        <span className="mt-0.5 block truncate text-[13px] text-gh-muted">
          {bet.sport}
          <span className="md:hidden">
            {' · '}
            <span className="gh-num" title="Staked">{gbp(bet.stake)}</span>
          </span>
        </span>
      </span>
      <span className="gh-num hidden w-[84px] shrink-0 text-right text-gh-soft md:block">{oddsText ?? '—'}</span>
      <span className="gh-num hidden w-[84px] shrink-0 text-right text-gh-soft md:block">{gbp(bet.stake)}</span>
      <span className="gh-num hidden w-[84px] shrink-0 text-right text-gh-soft md:block">{gbp(bet.returns)}</span>
      <span className="w-[76px] shrink-0 text-right md:w-[90px]">
        <span className="gh-num block font-semibold" style={{ color: plTone(profit) }}>{plText(profit)}</span>
        {oddsText && <span className="gh-num mt-0.5 block truncate text-xs text-gh-muted md:hidden">{oddsText}</span>}
      </span>
      <span className="w-7 shrink-0 text-right text-[13px] font-semibold text-gh-accent md:w-9">Edit</span>
    </button>
  )
}

// Every settled bet the filters let through, newest day first, twenty at a time.
export default function HistoryCard({ bets, onAdd, onEdit }) {
  const [shown, setShown] = useState(PAGE)
  const days = groupByDay(bets)
  const visible = daysToShow(days, shown)
  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">Settled bets</h2>
        <span className="text-[13px] text-gh-muted">{countBets(bets.length)}</span>
        <SmallButton className="ml-auto" onClick={onAdd}>Add bet</SmallButton>
      </div>
      <ColumnHeads>
        <span className="w-[64px]">Result</span>
        <span className="flex-1">Bet</span>
        <span className="w-[84px] text-right">Odds</span>
        <span className="w-[84px] text-right">Staked</span>
        <span className="w-[84px] text-right" title="Stakes included">Back</span>
        <span className="w-[90px] text-right">P/L</span>
        <span className="w-9" />
      </ColumnHeads>
      {visible.map((day) => (
        <section key={day.date} aria-label={`${weekday(day.date)} ${dayMonth(day.date)}`}>
          <h3 className="flex items-baseline gap-3 border-t border-gh-divider px-4 pt-[18px] pb-2 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase md:px-6">
            <span>
              {weekday(day.date)} {dayMonth(day.date)} · {countBets(day.bets.length)}
            </span>
            <span className="gh-num ml-auto text-[13px] tracking-normal" style={{ color: plTone(day.profit) }}>
              {plText(day.profit)}
            </span>
          </h3>
          {day.bets.map((bet) => <BetRow key={bet.id} bet={bet} onEdit={onEdit} />)}
        </section>
      ))}
      {visible.length < days.length && (
        <div className="border-t border-gh-divider px-4 py-3.5 md:px-6">
          <SmallButton onClick={() => setShown((n) => n + PAGE)}>Show more</SmallButton>
        </div>
      )}
    </Panel>
  )
}
