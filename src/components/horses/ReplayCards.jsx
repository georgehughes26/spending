import { useMemo, useState } from 'react'
import { LIVE_PICK_TIME, betStatus, bestPickTime, byOff, checkedDays, count, dayName, labelName, labelRank, odds, offTime, shortDay } from '../../lib/horses'
import { C, Chip, Panel, StatusPill, plColor, useMoney } from '../greyhounds/ui'
import { Cloth, EwPill } from './ui'

// The replay (horses/replay.py, ~/horses/REPLAY_SPEC.md): every price snapshot of each day scored as the live 09:30
// picks are, from that snapshot's prices, and settled at its bet365 price with Best Odds Guaranteed. Only days whose
// 09:30 replay made the live 09:30 picks exactly are counted.

const LIVE = LIVE_PICK_TIME
const DAY_CHIPS = 4
// shorter row names for a phone
const phoneName = (l) => (l === 'T-10' ? '10 min before' : l === 'eve' ? 'Night before' : labelName(l))

function TimeName({ label }) {
  return (
    <span className="flex min-w-0 items-center gap-2 font-semibold">
      <span className="truncate md:hidden">{phoneName(label)}</span>
      <span className="truncate max-md:hidden">{labelName(label)}</span>
      {label === LIVE && (
        <span className="shrink-0 rounded-full bg-[rgb(142_162_255/0.12)] px-2 py-0.5 text-[11px] font-semibold text-[#B4C1FF]">live</span>
      )}
    </span>
  )
}

const B = ({ children }) => <span className="font-semibold text-[#E8EAF0]">{children}</span>
const rowTone = (label) => (label === LIVE ? 'bg-[rgb(142_162_255/0.06)] shadow-[inset_3px_0_0_#8EA2FF]' : '')
const diffColor = (v) => (v === 0 ? C.muted : plColor(v))

function Heading({ title, children }) {
  return (
    <div className="px-4 py-3.5 md:px-6">
      <h2 className="gh-display text-xl font-semibold">{title}</h2>
      <p className="mt-1 max-w-[76ch] text-[13px] text-[#9BA1AE]">{children}</p>
    </div>
  )
}

// "Best pick time": one row per snapshot time, since the first replayed day.
function BestPickTimeCard({ table, first, days }) {
  const { pl, stake } = useMoney()
  const unsettled = table.reduce((n, r) => n + r.picks, 0) - table.reduce((n, r) => n + r.n, 0)
  const grid =
    'grid grid-cols-[minmax(0,1fr)_2.25rem_4.75rem_4.75rem] items-center gap-2 text-xs md:grid-cols-[minmax(0,1fr)_3rem_4.5rem_5.5rem_5.5rem_6.5rem] md:gap-4 md:text-[13px] lg:grid-cols-[minmax(0,1.4fr)_3rem_3rem_3.5rem_4.5rem_5.5rem_5.5rem_5rem_6.5rem]'
  return (
    <Panel className="py-2">
      <Heading title="Best pick time">
        Every price snapshot of each day scored exactly as the 09:30 picks are, from that snapshot’s prices, and settled at its bet365 price with
        Best Odds Guaranteed. Since {shortDay(first)}, {count(days)} day{days === 1 ? '' : 's'}. “Against 09:30” compares the same days: above zero,
        that time beat 09:30.
      </Heading>
      <div role="table" aria-label="Each snapshot time's results against 09:30">
        <div role="row" className={`${grid} border-t border-[#1A1D24] px-4 py-2 text-xs font-semibold text-[#6E7584] md:px-6 md:whitespace-nowrap`}>
          <span role="columnheader">Picked at</span>
          <span role="columnheader" className="text-right">Bets</span>
          <span role="columnheader" className="hidden text-right lg:block">Won</span>
          <span role="columnheader" className="hidden text-right lg:block">Placed</span>
          <span role="columnheader" className="hidden text-right md:block">Staked</span>
          <span role="columnheader" className="text-right">bet365<span className="max-md:hidden"> · BOG</span></span>
          <span role="columnheader" className="hidden text-right md:block">SP</span>
          <span role="columnheader" className="hidden text-right lg:block">Worst run</span>
          <span role="columnheader" className="text-right">Against 09:30</span>
        </div>
        {table.map((r) => (
          <div role="row" key={r.label} className={`${grid} gh-row border-t border-[#1A1D24] px-4 py-[11px] md:px-6 ${rowTone(r.label)}`}>
            <span role="rowheader" className="min-w-0"><TimeName label={r.label} /></span>
            <span role="cell" className="gh-num text-right text-[#C9CEDA]">{count(r.n)}</span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] lg:block">{count(r.won)}</span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] lg:block">{count(r.placed)}</span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] md:block">{stake(r.staked)}</span>
            <span role="cell" className="gh-num text-right font-semibold" style={{ color: plColor(r.pl) }}>{pl(r.pl)}</span>
            <span role="cell" className="gh-num hidden text-right md:block" style={{ color: plColor(r.sp) }}>{pl(r.sp)}</span>
            <span role="cell" className="gh-num hidden text-right lg:block" style={{ color: r.worst.units ? C.red : C.faint }}>
              {r.worst.units ? pl(-r.worst.units) : '—'}
            </span>
            <span role="cell" className="gh-num text-right font-semibold" style={{ color: r.label === LIVE ? C.faint : diffColor(r.diff) }}>
              {r.label === LIVE ? '—' : pl(r.diff)}
            </span>
          </div>
        ))}
        <p className="border-t border-[#1A1D24] px-4 py-3 text-xs text-[#9BA1AE] md:px-6">
          Bets are the settled ones; void bets are left out.{unsettled > 0 ? ` ${count(unsettled)} still to settle.` : ''} A race that had gone off has
          no picks at later times. “10 min before” scores each race at its own snapshot.
        </p>
      </div>
    </Panel>
  )
}

// "Pick overlap": whether a time differs from 09:30 because of different horses or different prices.
function OverlapCard({ table }) {
  const { pl } = useMoney()
  const rows = table.filter((r) => r.label !== LIVE)
  const grid =
    'grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-2 text-xs md:grid-cols-[minmax(0,1fr)_3.5rem_3.5rem_3.5rem_6rem_6rem] md:gap-4 md:text-[13px] lg:grid-cols-[minmax(0,1.4fr)_3rem_3.5rem_3.5rem_3.5rem_6rem_6rem_6.5rem]'
  return (
    <Panel className="py-2">
      <Heading title="Pick overlap">
        Is a time different because it backs different horses, or the same horses at different prices? <B>Same</B>: picks 09:30 made too.{' '}
        <B>Extra</B>: picks only this time made. <B>Missed</B>: 09:30 picks it didn’t make. The two P/L columns add up to the difference against
        09:30, at bet365 · BOG.
      </Heading>
      <div role="table" aria-label="Each snapshot time's picks against 09:30's">
        <div role="row" className={`${grid} border-t border-[#1A1D24] px-4 py-2 text-xs font-semibold text-[#6E7584] md:px-6 md:whitespace-nowrap`}>
          <span role="columnheader">Picked at</span>
          <span role="columnheader" className="hidden text-right lg:block">Picks</span>
          <span role="columnheader" className="hidden text-right md:block">Same</span>
          <span role="columnheader" className="hidden text-right md:block">Extra</span>
          <span role="columnheader" className="hidden text-right md:block">Missed</span>
          <span role="columnheader" className="text-right">Same horses</span>
          <span role="columnheader" className="text-right">Other horses</span>
          <span role="columnheader" className="hidden text-right lg:block">Against 09:30</span>
        </div>
        {rows.map((r) => (
          <div role="row" key={r.label} className={`${grid} gh-row border-t border-[#1A1D24] px-4 py-[11px] md:px-6`}>
            <span role="rowheader" className="min-w-0">
              <TimeName label={r.label} />
              <span className="gh-num mt-0.5 block text-[11px] text-[#9BA1AE] md:hidden">
                <span className="whitespace-nowrap">{count(r.overlap.same)} same</span> ·{' '}
                <span className="whitespace-nowrap">{count(r.overlap.extra)} extra</span> ·{' '}
                <span className="whitespace-nowrap">{count(r.overlap.missed)} missed</span>
              </span>
            </span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] lg:block">{count(r.picks)}</span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] md:block">{count(r.overlap.same)}</span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] md:block">{count(r.overlap.extra)}</span>
            <span role="cell" className="gh-num hidden text-right text-[#C9CEDA] md:block">{count(r.overlap.missed)}</span>
            <span role="cell" className="gh-num text-right font-semibold" style={{ color: diffColor(r.same) }}>{pl(r.same)}</span>
            <span role="cell" className="gh-num text-right font-semibold" style={{ color: diffColor(r.horses) }}>{pl(r.horses)}</span>
            <span role="cell" className="gh-num hidden text-right font-semibold lg:block" style={{ color: diffColor(r.diff) }}>{pl(r.diff)}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}

function ReplayPick({ r }) {
  const { pl } = useMoney()
  const status = betStatus(r)
  const settledPl = r.settled_at && r.result !== 'void' && r.pl_bog != null ? Number(r.pl_bog) : null
  return (
    <div className="min-w-0 rounded-xl border border-[#1E2129] bg-[#0D0F13] px-3 py-2.5">
      <div className="flex items-center gap-2">
        <Cloth cloth={r.cloth} silk={r.silk} compact />
        <span className="truncate text-[13px] font-semibold">{r.horse}</span>
        <span className="ml-auto shrink-0"><EwPill stake={r.stake} /></span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9BA1AE]">
        <span className="gh-num">{offTime(r)}</span>
        <span className="gh-num text-[#E8EAF0]">{odds(r.b365_price, r.b365_frac)}</span>
        <span>value <span className="gh-num text-[#E8EAF0]">{r.ev != null ? Number(r.ev).toFixed(2) : '—'}</span></span>
        <span className="ml-auto flex items-center gap-2">
          <StatusPill tone={status.tone}>{status.text}</StatusPill>
          {settledPl != null && <span className="gh-num font-semibold" style={{ color: plColor(settledPl) }}>{pl(settledPl)}</span>}
        </span>
      </div>
    </div>
  )
}

// One day: each snapshot's picks side by side, in time order.
function ReplayDayCard({ rows, runs, days }) {
  const [picked, setPicked] = useState(null)
  const day = picked && days.includes(picked) ? picked : days[0]
  const labels = runs.filter((r) => r.day === day).sort((a, b) => labelRank(a.label) - labelRank(b.label))
  const mine = rows.filter((r) => r.day === day)
  const older = days.slice(DAY_CHIPS)
  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <div className="min-w-0">
          <h2 className="gh-display text-xl font-semibold">{dayName(day)}, every pick time</h2>
          <p className="mt-1 text-[13px] text-[#9BA1AE]">Each snapshot’s picks: bet365’s price then, the value, and the result.</p>
        </div>
        {days.length > 1 && (
          <div className="ml-auto flex flex-wrap gap-1.5" role="group" aria-label="Day">
            {days.slice(0, DAY_CHIPS).map((d) => (
              <Chip key={d} on={d === day} onClick={() => setPicked(d)}>{dayName(d)}</Chip>
            ))}
            {older.length > 0 && (
              <select
                aria-label="An earlier day"
                value={older.includes(day) ? day : ''}
                onChange={(e) => e.target.value && setPicked(e.target.value)}
                className={`min-h-9 cursor-pointer rounded-lg border bg-transparent px-2.5 text-[13px] font-semibold outline-none ${
                  older.includes(day) ? 'border-[#3A3F4C] bg-[#1A1D24] text-[#E8EAF0]' : 'border-[#1E2129] text-[#9BA1AE]'
                }`}
              >
                <option value="">Earlier</option>
                {older.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
              </select>
            )}
          </div>
        )}
      </div>
      {labels.map((run) => {
        const picks = mine.filter((r) => r.label === run.label).sort(byOff)
        const off = Number(run.races_off) || 0
        return (
          <section
            key={run.label}
            aria-label={labelName(run.label)}
            className={`flex flex-col gap-2.5 border-t border-[#1A1D24] px-4 py-3 md:flex-row md:gap-5 md:px-6 ${rowTone(run.label)}`}
          >
            <div className="shrink-0 md:w-44">
              <TimeName label={run.label} />
              <div className="mt-0.5 text-xs text-[#9BA1AE]">
                {count(picks.length)} pick{picks.length === 1 ? '' : 's'} · {count(run.races_scored)} scored{off ? ` · ${count(off)} off` : ''}
              </div>
            </div>
            {picks.length ? (
              <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {picks.map((r) => <ReplayPick key={`${r.race_id}|${r.selection_id}`} r={r} />)}
              </div>
            ) : (
              <p className="self-center text-[13px] text-[#6E7584]">No picks.</p>
            )}
          </section>
        )
      })}
    </Panel>
  )
}

// The replay's cards for the Prices tab, or why there's nothing yet.
export default function ReplayCards({ replay }) {
  const { days: dayRows, rows, runs, error } = replay ?? {}
  const checked = useMemo(() => checkedDays(dayRows), [dayRows])
  const mine = useMemo(() => (rows ?? []).filter((r) => checked.has(r.day)), [rows, checked])
  const myRuns = useMemo(() => (runs ?? []).filter((r) => checked.has(r.day)), [runs, checked])
  const table = useMemo(() => bestPickTime(mine, myRuns), [mine, myRuns])
  const days = useMemo(() => [...checked].sort().reverse(), [checked])

  if (error) {
    return (
      <p className="text-sm text-[#FF7A7A]">
        Couldn't load the replay: {error}. If this says horse_replay is missing, run supabase/migration_horses_replay.sql in the Supabase SQL Editor.
      </p>
    )
  }
  if (!dayRows || !rows || !runs) return <p className="text-sm text-[#9BA1AE]">Loading the replay…</p>
  const failed = dayRows.filter((d) => d.check_passed === false)
  const leftOut = failed.length ? (
    <p className="text-[13px] text-[#F5B841]">
      {count(failed.length)} day{failed.length === 1 ? '' : 's'} left out ({failed.map((d) => shortDay(d.day)).join(', ')}): the 09:30 replay didn’t make the
      live 09:30 picks, so the replay isn’t trusted for {failed.length === 1 ? 'that day' : 'those days'}.
    </p>
  ) : null
  if (!days.length) {
    return (
      <>
        <Panel className="p-5 sm:p-6">
          <h2 className="gh-display text-xl font-semibold">Best pick time</h2>
          <p className="mt-1 max-w-[76ch] text-[13px] text-[#9BA1AE]">
            {dayRows.length
              ? 'No day counts yet: a day counts once its 09:30 replay makes the live 09:30 picks exactly.'
              : 'Each finished day is replayed at every price snapshot, after the racing. The first table shows here once a day has been replayed.'}
          </p>
        </Panel>
        {leftOut}
      </>
    )
  }
  return (
    <>
      <BestPickTimeCard table={table} first={days.at(-1)} days={days.length} />
      {leftOut}
      <OverlapCard table={table} />
      <ReplayDayCard rows={mine} runs={myRuns} days={days} />
    </>
  )
}
