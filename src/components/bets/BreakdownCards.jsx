import Card from '../Card'
import { dayMonth } from '../../lib/health/dates'
import { money, percent, profitOf, resultOf, signed } from '../../lib/bets'
import { Legend, Note } from '../health/parts'
import { betTheme, TINT } from './betTheme'

const PENDING = 'border border-dashed border-zinc-500 text-zinc-300'

export function ResultBadge({ bet, short = false }) {
  const r = resultOf(bet)
  return <span className={`flex h-7 items-center justify-center rounded-md text-xs font-semibold ${short ? '' : 'min-w-11 px-2'} ${TINT[r.value] ?? PENDING}`}>{short ? r.short : r.label}</span>
}

function Row({ label, value, note }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 text-sm">
      <span className="shrink-0 text-zinc-400">{label}</span>
      <span className="min-w-0 text-right">
        <span className="font-semibold text-zinc-100">{value}</span>
        {note && <span className="block truncate text-xs text-zinc-400">{note}</span>}
      </span>
    </div>
  )
}

const betNote = (bet) => bet && `${bet.name}, ${dayMonth(bet.bet_date)}`

// `bets` is newest first; the form guide reads left to right like a league table.
export function ResultsCard({ bets, summary }) {
  const t = betTheme
  const parts = [
    { label: 'Won', count: summary.won, color: t.won },
    { label: 'EW or part', count: summary.eachWay, color: t.partial },
    { label: 'Lost', count: summary.lost, color: t.lost },
  ]
  return (
    <Card title="Results" className="h-full">
      <div className="flex h-5 gap-0.5 overflow-hidden rounded-md" role="img" aria-label={parts.map((p) => `${p.label} ${p.count}`).join(', ')}>
        {parts.filter((p) => p.count > 0).map((p) => <div key={p.label} style={{ flexGrow: p.count, background: p.color }} />)}
      </div>
      <Legend items={parts.map((p) => ({ kind: 'bar', color: p.color, label: `${p.label} ${p.count}` }))} />

      <h3 className="mt-5 mb-2 text-sm font-semibold text-zinc-100">Last {Math.min(10, bets.length)}, newest on the right</h3>
      <div className="grid grid-cols-10 gap-1">
        {bets.slice(0, 10).reverse().map((b) => <span key={b.id} title={`${b.name}: ${signed(profitOf(b))}`}><ResultBadge bet={b} short /></span>)}
      </div>

      <div className="mt-4 divide-y border-t divide-white/10 border-white/10">
        <Row label="Biggest win" value={summary.best ? signed(profitOf(summary.best)) : '—'} note={betNote(summary.best)} />
        <Row label="Biggest loss" value={summary.worst ? signed(profitOf(summary.worst)) : '—'} note={betNote(summary.worst)} />
        <Row label="Average stake" value={summary.averageStake == null ? '—' : money(summary.averageStake)} />
      </div>
    </Card>
  )
}

// Bars grow right from the middle for a profit and left for a loss.
export function SportsCard({ sports }) {
  const t = betTheme
  const biggest = Math.max(0.01, ...sports.map((s) => Math.abs(s.profit)))
  return (
    <Card title="By sport" className="h-full">
      <Note>Best first. Losses go left, profits go right.</Note>
      <ul className="flex flex-col gap-4">
        {sports.map((s) => {
          const half = (Math.abs(s.profit) / biggest) * 50
          return (
            <li key={s.sport}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-zinc-100">{s.sport}</span>
                <span className="font-semibold text-zinc-100">{signed(s.profit)}</span>
              </div>
              <div className="relative mt-1.5 h-3 rounded-md bg-white/5">
                <div
                  className={`absolute inset-y-0 ${s.profit < 0 ? 'rounded-l-md' : 'rounded-r-md'}`}
                  style={{ width: `${half}%`, left: s.profit < 0 ? `${50 - half}%` : '50%', background: s.profit < 0 ? t.lost : t.won }}
                />
                <div className="absolute -inset-y-0.5 left-1/2 w-px bg-zinc-500" />
              </div>
              <div className="mt-1 text-xs text-zinc-400">
                {s.bets} bet{s.bets === 1 ? '' : 's'} · {money(s.staked)} staked · {percent(s.winRate)} won · ROI {percent(s.roi, true)}
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
