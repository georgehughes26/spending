import { dayMonth } from '../../lib/health/dates'
import { profitOf, resultOf } from '../../lib/bets'
import { C, CardLabel, Panel } from '../greyhounds/ui'
import { countBets, gbp, plText, plTone, TINT } from './look'

const betNote = (bet) => bet && `${bet.name}, ${dayMonth(bet.bet_date)}`

function Line({ label, value, note, color }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
      <dt className="shrink-0 text-gh-muted">{label}</dt>
      <dd className="min-w-0 text-right">
        <span className="gh-num font-semibold" style={{ color }}>{value}</span>
        {note && <span className="block truncate text-xs text-gh-faint">{note}</span>}
      </dd>
    </div>
  )
}

// The side card: how the bets went, the last ten in a row, and the biggest win and loss.
// bets: newest first, so the form guide reads left to right like a league table.
export function ResultsCard({ bets, summary }) {
  const parts = [
    { key: 'won', label: 'won', count: summary.won, color: C.green },
    { key: 'each_way', label: 'EW or part', count: summary.eachWay, color: C.accent },
    { key: 'lost', label: 'lost', count: summary.lost, color: C.red },
  ]
  const last = bets.slice(0, 10).reverse()
  return (
    <Panel className="p-[22px]">
      <CardLabel>Results</CardLabel>
      <div className="mt-3.5 grid grid-cols-3 gap-3">
        {parts.map((p) => (
          <div key={p.key}>
            <div className="gh-num text-[22px] font-semibold" style={{ color: p.count ? p.color : C.faint }}>{p.count}</div>
            <div className="text-xs text-gh-muted">{p.label}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-[3px]" role="img" aria-label={parts.map((p) => `${p.count} ${p.label}`).join(', ')}>
        {parts.filter((p) => p.count > 0).map((p) => <span key={p.key} style={{ flexGrow: p.count, background: p.color }} />)}
      </div>

      <h3 className="mt-[18px] text-xs text-gh-muted">Last {last.length}, newest on the right</h3>
      <ol className="mt-2 grid grid-cols-10 gap-1">
        {last.map((b) => {
          const r = resultOf(b)
          return (
            <li
              key={b.id}
              title={`${b.name}: ${plText(profitOf(b))}`}
              className={`flex h-7 items-center justify-center rounded-md text-[11px] font-bold ${TINT[b.result] ?? 'bg-gh-hover text-gh-muted'}`}
            >
              <span aria-hidden="true">{r.short}</span>
              <span className="sr-only">{r.label}</span>
            </li>
          )
        })}
      </ol>

      <dl className="mt-[18px] border-t border-gh-line pt-1">
        <Line label="Biggest win" value={summary.best ? plText(profitOf(summary.best)) : '—'} note={betNote(summary.best)} color={summary.best ? C.green : C.faint} />
        <Line label="Biggest loss" value={summary.worst ? plText(profitOf(summary.worst)) : '—'} note={betNote(summary.worst)} color={summary.worst ? C.red : C.faint} />
        <Line label="Average stake" value={summary.averageStake == null ? '—' : gbp(summary.averageStake)} />
      </dl>
    </Panel>
  )
}

// One row a sport, best first. The bar grows right from the middle for a profit and left for a loss.
export function SportsCard({ sports }) {
  const biggest = Math.max(0.01, ...sports.map((s) => Math.abs(s.profit)))
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">By sport</h2>
        <p className="mt-1 text-[13px] text-gh-muted">Best first. Profits go right of the line, losses left.</p>
      </div>
      <ul>
        {sports.map((s) => {
          const half = (Math.abs(s.profit) / biggest) * 50
          return (
            <li key={s.sport} className="border-t border-gh-divider px-4 py-3.5 md:px-6">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[15px] font-semibold">{s.sport}</span>
                <span className="gh-num shrink-0 font-semibold" style={{ color: plTone(s.profit) }}>{plText(s.profit)}</span>
              </div>
              <div className="relative mt-2 h-1.5 rounded-[3px] bg-gh-line" aria-hidden="true">
                <span
                  className="absolute inset-y-0 block rounded-[3px]"
                  style={{ width: `${half}%`, left: s.profit < 0 ? `${50 - half}%` : '50%', background: s.profit < 0 ? C.red : C.green }}
                />
                <span className="absolute -inset-y-1 left-1/2 w-px bg-[#3A4664]" />
              </div>
              <div className="mt-2 text-xs text-gh-muted">
                {countBets(s.bets)} · {s.won} won · <span className="gh-num">{gbp(s.staked)}</span> staked ·{' '}
                <span className="gh-num">{plText(s.roi)}</span> per £100 staked
              </div>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
