import { useState } from 'react'
import Card from '../Card'
import { GhostButton } from '../health/parts'
import { count, dayLabel, dayTotals, price, raceTime, signed, spDueText, splitRaces } from '../../lib/greyhounds'
import { DayPicker, Dog, ResultBadge } from './parts'

const FIRST = { toCome: 6, rest: 12 }

function Move({ race }) {
  if (!race.open_price) return <span className="text-zinc-500">—</span>
  const bsp = price(race.model_bsp)
  const move = {
    shortened: <span className="text-zinc-300"><span aria-hidden="true">↓ </span>shortened to {bsp}</span>,
    drifted: <span className="text-zinc-300"><span aria-hidden="true">↑ </span>drifted to {bsp}</span>,
    steady: <span className="text-zinc-300">steady</span>,
  }[race.price_move]
  return (
    <span>
      <span className="font-medium text-zinc-100 tabular-nums">{price(race.open_price)}</span>
      {move && <span className="block text-xs">{move}</span>}
    </span>
  )
}

function Winner({ race }) {
  if (!race.winner_trap) return <span className="text-zinc-500">—</span>
  return (
    <span className="min-w-0">
      <Dog trap={race.winner_trap} name={race.winner} muted />
      <span className="block text-xs text-zinc-400">
        {race.winner_sp || 'SP to come'}
        {race.fav_trap ? ` · fav trap ${race.fav_trap}` : ''}
      </span>
    </span>
  )
}

function why(race) {
  if (race.status === 'skipped') return 'Skipped: fewer than half the dogs had form at this track and distance.'
  if (race.status === 'not counted') return 'Not counted: picked after the race had started.'
  return null
}

// Phones: one block per race.
function RaceItem({ race, now }) {
  const note = why(race)
  return (
    <li className="flex gap-3 py-3">
      <span className="w-11 shrink-0 pt-0.5 text-sm font-semibold text-zinc-100 tabular-nums">{raceTime(race)}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 pt-0.5 text-sm">
            <span className="font-medium text-zinc-100">{race.track}</span>{' '}
            <span className="text-zinc-400">{[race.grade, race.distance && `${race.distance}m`].filter(Boolean).join(' · ')}</span>
          </span>
          <ResultBadge race={race} now={now} />
        </div>
        <div className="mt-1.5 flex min-w-0 items-center gap-2 text-sm">
          <Dog trap={race.model_trap} name={race.model_pick} />
          {race.win_chance != null && <span className="shrink-0 text-zinc-400 tabular-nums">{race.win_chance}%</span>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-zinc-400">
          {race.open_price && (
            <span>
              Opened {price(race.open_price)}
              {race.price_move === 'shortened' && `, shortened to ${price(race.model_bsp)}`}
              {race.price_move === 'drifted' && `, drifted to ${price(race.model_bsp)}`}
              {race.price_move === 'steady' && ', steady'}
            </span>
          )}
          {race.rp_trap && <span>Racing Post: trap {race.rp_trap}{race.agree ? ' (same pick)' : ` ${race.rp_pick ?? ''}`}</span>}
        </div>
        {race.winner_trap && (
          <div className="mt-1 text-xs text-zinc-400">
            Winner: <span className="text-zinc-200">trap {race.winner_trap} {race.winner}</span>
            {race.winner_sp ? `, ${race.winner_sp}` : ', SP to come'}
          </div>
        )}
        {note && <div className="mt-1 text-xs text-zinc-400">{note}</div>}
      </div>
    </li>
  )
}

// Wider screens: a table.
function RaceTable({ races, now, cols }) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead>
        <tr className="text-xs text-zinc-400">
          <th scope="col" className="w-14 pb-2 font-medium">Time</th>
          <th scope="col" className="w-32 pb-2 font-medium">Race</th>
          <th scope="col" className="pb-2 font-medium">Model's pick</th>
          <th scope="col" className="w-16 pb-2 font-medium">Chance</th>
          {cols.open && <th scope="col" className="w-32 pb-2 font-medium">Opened</th>}
          {cols.rp && <th scope="col" className="pb-2 font-medium">Racing Post</th>}
          <th scope="col" className="pb-2 font-medium">Winner</th>
          <th scope="col" className="w-32 pb-2 text-right font-medium">Result</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-white/10">
        {races.map((race) => (
          <tr key={race.race_id} className="align-top">
            <td className="py-2.5 font-semibold text-zinc-100 tabular-nums">{raceTime(race)}</td>
            <td className="py-2.5 pr-2">
              <span className="block truncate font-medium text-zinc-100">{race.track}</span>
              <span className="block text-xs text-zinc-400">{[race.grade, race.distance && `${race.distance}m`].filter(Boolean).join(' · ')}</span>
            </td>
            <td className="py-2.5 pr-3"><span className="flex min-w-0"><Dog trap={race.model_trap} name={race.model_pick} /></span></td>
            <td className="py-2.5 text-zinc-300 tabular-nums">{race.win_chance != null ? `${race.win_chance}%` : '—'}</td>
            {cols.open && <td className="py-2.5 pr-2"><Move race={race} /></td>}
            {cols.rp && (
              <td className="py-2.5 pr-3">
                <span className="flex min-w-0"><Dog trap={race.rp_trap} name={race.rp_pick} muted /></span>
                {race.agree && <span className="block text-xs text-zinc-400">Same as the model</span>}
              </td>
            )}
            <td className="py-2.5 pr-3"><span className="flex min-w-0 flex-col"><Winner race={race} /></span></td>
            <td className="py-2.5 text-right">
              <ResultBadge race={race} now={now} />
              {why(race) && <span className="mt-1 block text-xs text-zinc-400">{race.status === 'skipped' ? 'Too little form' : 'Picked after the off'}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Section({ title, races, first, now, cols }) {
  const [shown, setShown] = useState(first)
  if (!races.length) return null
  const visible = races.slice(0, shown)
  return (
    <section className="mt-5 first-of-type:mt-0">
      <h3 className="mb-1 text-sm font-semibold text-zinc-100">
        {title} <span className="font-normal text-zinc-400">{count(races.length)}</span>
      </h3>
      <ul className="divide-y divide-white/10 md:hidden">
        {visible.map((race) => <RaceItem key={race.race_id} race={race} now={now} />)}
      </ul>
      <div className="hidden md:block"><RaceTable races={visible} now={now} cols={cols} /></div>
      {shown < races.length && (
        <div className="mt-3">
          <GhostButton onClick={() => setShown((n) => n + 20)}>Show more ({count(races.length - shown)} left)</GhostButton>
        </div>
      )}
    </section>
  )
}

// One day's picks: races still to run first, then results, latest first.
// dayRow is the day's gh_days row, so the line above the table adds up exactly as the scoreboard and charts do.
export default function PicksCard({ day, days, onDay, races, dayRow, error, test, rpNote, now }) {
  const split = races ? splitRaces(races, now) : null
  const t = dayRow ? dayTotals(dayRow) : null
  // Replays have no opening prices or Racing Post picks, so those columns go.
  const cols = { open: races?.some((r) => r.open_price), rp: races?.some((r) => r.rp_trap) }
  return (
    <Card title="Picks" action={days.length > 0 && <DayPicker day={day} days={days} onDay={onDay} />}>
      {day && (
        <div className="mb-4">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-300">
            <span className="font-medium text-zinc-100">{dayLabel(day)}</span>
            {test && (
              <span className="rounded-md border border-neon-yellow/40 bg-neon-yellow/15 px-2 py-0.5 text-xs font-semibold text-neon-yellow">
                Test day, not counted
              </span>
            )}
          </p>
          {t && (
            <p className="mt-1 text-sm text-zinc-400">
              {count(t.races)} races: {count(t.settled)} settled, {count(t.toRun)} to run or awaiting a result, {count(t.skipped)} skipped
              {t.notCounted ? `, ${count(t.notCounted)} not counted` : ''}.
              {t.model.n > 0 && (
                <>
                  {' '}Model: <span className="font-medium text-zinc-100">{count(t.model.wins)} won from {count(t.model.n)}</span>,{' '}
                  <span className="font-medium text-zinc-100">{signed(t.model.pl)}</span>
                  {t.spDue > 0 ? ` (${spDueText(t.spDue)}, counted £0 until then)` : ''}.
                </>
              )}
            </p>
          )}
          {rpNote && <p className="mt-1 text-sm text-zinc-400">{rpNote}</p>}
        </div>
      )}
      {error && <p className="text-sm text-neon-red">Couldn't load this day's picks: {error}</p>}
      {!races && !error && day && <p className="text-sm text-zinc-400">Loading the picks…</p>}
      {races && races.length === 0 && <p className="text-sm text-zinc-400">No picks on this day.</p>}
      {split && (
        <div key={day}>
          <Section title="To run" races={split.toCome} first={FIRST.toCome} now={now} cols={cols} />
          <Section title="Finished" races={split.rest} first={FIRST.rest} now={now} cols={cols} />
        </div>
      )}
      {races?.some((r) => r.result_source === 'provisional') && (
        <p className="mt-4 text-xs text-zinc-400">
          Results on the day are provisional: bet365's, with its SP, about half an hour after the race, or Betfair's until then
          (an SP shown as BSP is Betfair's). GBGB's official result and SP replace them the next morning.
        </p>
      )}
    </Card>
  )
}
