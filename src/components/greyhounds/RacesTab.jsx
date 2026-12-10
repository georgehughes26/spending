import { useMemo, useState } from 'react'
import { count, outcome, raceTime } from '../../lib/greyhounds'
import { ChanceBar, Chip, ColumnHeads, Panel, StatusPill, Trap } from './ui'

const PAGE = 30
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'bets', label: 'Bets only' },
  { value: 'done', label: 'Finished' },
  { value: 'run', label: 'To run' },
]
const TONE = { won: 'won', lost: 'lost' }

// A race's result as a pill: Won / Lost / To run / Result due / Skipped / Not counted.
function racePill(race, now) {
  const r = outcome(race, now)
  if (r.tone in TONE) return { tone: TONE[r.tone], text: r.label }
  if (r.label === 'Result due') return { tone: 'due', text: r.label }
  if (r.label === 'To run') return { tone: 'run', text: r.label }
  return { tone: 'off', text: r.label }
}

const finished = (race) => race.status === 'settled'

function RaceRow({ race, stake, now }) {
  const pill = racePill(race, now)
  const skipped = race.status === 'skipped'
  const track = [race.track, [race.grade, race.distance && `${race.distance}m`].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
  return (
    <div className="gh-row flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-[#1A1D24] px-4 py-3 md:flex-nowrap md:gap-4 md:px-6">
      <span className="gh-num w-11 shrink-0 font-semibold md:w-12">{raceTime(race)}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Trap trap={race.model_trap} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {race.model_pick ?? '—'}
            {stake ? <span className="font-medium text-[#9BA1AE]"> · {stake}u bet</span> : null}
          </span>
          <span className="mt-0.5 block truncate text-xs text-[#9BA1AE]">{track}</span>
        </span>
      </span>
      <span className="order-1 shrink-0 md:hidden">
        <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
      </span>
      <span className="order-2 h-0 basis-full md:hidden" aria-hidden="true" />
      <ChanceBar
        chance={skipped ? null : race.win_chance}
        stake={stake ?? 0}
        className="order-3 w-[96px] shrink-0 md:order-none md:w-[120px]"
      />
      <span className="order-3 min-w-0 flex-1 truncate text-[#C9CEDA] md:order-none md:basis-[180px]">
        <span className="text-xs text-[#6E7584] md:hidden">Winner </span>
        {race.winner_trap ? `T${race.winner_trap} ${race.winner ?? ''}` : '—'}
      </span>
      <span className="hidden w-[110px] shrink-0 text-right md:inline-block">
        <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
      </span>
    </div>
  )
}

// Every race the model picked today. races is today's live gh_races (null while loading); bets gives our stakes.
export default function RacesTab({ races, error, bets, today, now }) {
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const stakes = useMemo(() => new Map((bets ?? []).filter((b) => b.day === today).map((b) => [b.race_id, Number(b.stake)])), [bets, today])

  const list = useMemo(() => [...(races ?? [])].sort((a, b) => a.race_dt.localeCompare(b.race_dt)), [races])
  const needle = q.trim().toLowerCase()
  const matching = list.filter((r) => {
    if (filter === 'bets' && !stakes.has(r.race_id)) return false
    if (filter === 'done' && !finished(r)) return false
    if (filter === 'run' && (finished(r) || r.status === 'skipped' || Date.parse(r.race_dt) <= now)) return false
    return !needle || (r.model_pick ?? '').toLowerCase().includes(needle) || (r.track ?? '').toLowerCase().includes(needle)
  })
  const run = list.filter(finished).length
  const won = list.filter((r) => r.model_won === 1).length
  const summary = `${count(list.length)} races · ${count(run)} run, model won ${count(won)} · ${count(stakes.size)} bet${stakes.size === 1 ? '' : 's'}`

  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-xl font-semibold">All races today</h2>
        {races && list.length > 0 && <span className="text-[13px] text-[#9BA1AE]">{summary}</span>}
        <label className="flex w-full items-center gap-2 text-[13px] text-[#9BA1AE] sm:ml-auto sm:w-auto">
          Search
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setShown(PAGE)
            }}
            placeholder="Dog or track"
            className="min-h-9 w-full min-w-0 rounded-lg border border-[#262A34] bg-[#0A0B0E] px-2.5 text-[13px] text-[#E8EAF0] outline-none focus:border-[#8EA2FF] sm:w-44"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5 px-4 pb-3 md:px-6" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <Chip
            key={f.value}
            on={filter === f.value}
            onClick={() => {
              setFilter(f.value)
              setShown(PAGE)
            }}
          >
            {f.label}
          </Chip>
        ))}
      </div>

      {error && <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#FF7A7A] md:px-6">Couldn't load today's races: {error}.</p>}
      {!error && !races && <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#9BA1AE] md:px-6">Loading today's races…</p>}
      {!error && races && list.length === 0 && (
        <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#9BA1AE] md:px-6">No races picked yet today. The picks come from about 9am.</p>
      )}

      {list.length > 0 && (
        <>
          <ColumnHeads>
            <span className="w-12">Time</span>
            <span className="flex-1">Model’s pick</span>
            <span className="w-[120px]">Chance</span>
            <span className="flex-1 basis-[180px]">Winner</span>
            <span className="w-[110px] text-right">Result</span>
          </ColumnHeads>
          {matching.slice(0, shown).map((r) => <RaceRow key={r.race_id} race={r} stake={stakes.get(r.race_id)} now={now} />)}
          {matching.length === 0 && <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#9BA1AE] md:px-6">No races match.</p>}
          {matching.length > shown && (
            <div className="border-t border-[#1A1D24] px-4 py-3.5 md:px-6">
              <button
                type="button"
                onClick={() => setShown(shown + PAGE)}
                className="min-h-9 cursor-pointer rounded-lg border border-[#262A34] px-3.5 text-[13px] font-semibold text-[#E8EAF0] hover:bg-[#171A21]"
              >
                Show more ({count(matching.length - shown)} left)
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}
