import { useMemo, useState } from 'react'
import { LIVE_START, count, odds, outcome, pickTotals, raceTime, shortDay } from '../../lib/greyhounds'
import { C, ChanceBar, Chip, ColumnHeads, Panel, StatusPill, Trap, plColor, useMoney } from './ui'

const PAGE = 30
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'bets', label: 'Bets only' },
  { value: 'done', label: 'Finished' },
  { value: 'run', label: 'To run' },
]
const TONE = { won: 'won', lost: 'lost' }

// A race's result as a pill: Won / Lost / Void / To run / Result due / Skipped / Not counted.
function racePill(race, now) {
  const r = outcome(race, now)
  if (r.tone in TONE) return { tone: TONE[r.tone], text: r.label }
  if (r.label === 'Result due') return { tone: 'due', text: r.label }
  if (r.label === 'To run') return { tone: 'run', text: r.label }
  return { tone: 'off', text: r.label }
}

// Run and resulted: settled, or void (the pick didn't run, so no units)
const finished = (race) => race.status === 'settled' || race.status === 'void'
const twoDp = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// The pick's first bet365 price ('5/2', else decimal), or null before it has one.
const firstPrice = (race) => (race.model_b365 == null ? null : race.model_b365_frac || odds(race.model_b365))

// Every pick at 1 unit, paid like the bets: today, this month and since live tracking began.
function PickTotals({ days, error, today }) {
  const { on, size, pl } = useMoney()
  const money = (u) => (on ? `£${twoDp.format(u * size)}` : `${twoDp.format(u)}u`)
  const t = days ? pickTotals(days, today) : null
  const month = new Date(`${today}T12:00:00Z`).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })
  const lines = t
    ? [
        { label: 'Today', ...t.today },
        { label: month, ...t.month },
        { label: `Since ${shortDay(LIVE_START)}`, ...t.total },
      ]
    : []
  const num = 'gh-num px-2 py-2.5 text-right text-gh-soft'
  return (
    <Panel className="mb-5 py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">All picks</h2>
        <p className="mt-1 max-w-[70ch] text-[13px] text-gh-muted">
          1 unit on every pick, not just the bets, at bet365 · BOG.
          {t?.total.noPrice ? ` ${count(t.total.noPrice)} pick${t.total.noPrice === 1 ? '' : 's'} bet365 never priced ${t.total.noPrice === 1 ? 'is' : 'are'} left out.` : ''}
        </p>
      </div>
      {error && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-red md:px-6">Couldn't load the totals: {error}.</p>}
      {!error && !days && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-muted md:px-6">Loading the totals…</p>}
      {t && (
        // phones: each period on its own line, the counts under it
        <ul className="border-t border-gh-divider text-[13px] sm:hidden">
          {lines.map((l) => (
            <li key={l.label} className="flex items-start justify-between gap-3 border-t border-gh-divider px-4 py-3 first:border-t-0">
              <span className="min-w-0">
                <span className="block font-semibold">{l.label}</span>
                <span className="mt-0.5 block text-xs text-gh-muted">
                  {count(l.n)} settled{l.void ? ` · ${count(l.void)} void` : ''} · {count(l.won)} won{l.n ? ` · ${money(l.returned)} returned` : ''}
                </span>
              </span>
              <span className="gh-num shrink-0 font-semibold" style={{ color: plColor(l.n ? l.pl : null) }}>{l.n ? pl(l.pl) : '—'}</span>
            </li>
          ))}
        </ul>
      )}
      {t && (
        <table className="hidden w-full border-t border-gh-divider text-[13px] sm:table">
          <thead>
            <tr className="text-xs text-gh-faint">
              <th scope="col" className="px-4 py-2 text-left font-semibold md:px-6"><span className="sr-only">When</span></th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Settled</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Void</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Won</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Staked</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Returned</th>
              <th scope="col" className="py-2 pr-4 pl-2 text-right font-semibold md:pr-6">P/L</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label} className="border-t border-gh-divider">
                <th scope="row" className="px-4 py-2.5 text-left font-semibold whitespace-nowrap md:px-6">{l.label}</th>
                <td className={num}>{count(l.n)}</td>
                <td className={num}>{count(l.void)}</td>
                <td className={num}>{count(l.won)}</td>
                <td className={num}>{l.n ? money(l.n) : '—'}</td>
                <td className={num}>{l.n ? money(l.returned) : '—'}</td>
                <td className="gh-num py-2.5 pr-4 pl-2 text-right font-semibold whitespace-nowrap md:pr-6" style={{ color: plColor(l.n ? l.pl : null) }}>
                  {l.n ? pl(l.pl) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

function RaceRow({ race, stake, now }) {
  const { pl } = useMoney()
  const pill = racePill(race, now)
  const skipped = race.status === 'skipped'
  const price = firstPrice(race)
  // settled: its units, or '—' when bet365 never priced it (left out); void: 0, the stake back
  const isVoid = race.status === 'void'
  const units = isVoid ? 0 : finished(race) && race.model_units != null ? Number(race.model_units) : null
  const unitsText = finished(race) ? pl(units) : ''
  const unitsColor = isVoid ? C.faint : plColor(units)
  const unitsTitle = isVoid ? 'Didn’t run: void, the stake back' : units == null && price == null ? 'No bet365 price: left out' : undefined
  const track = [race.track, [race.grade, race.distance && `${race.distance}m`].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
  return (
    <div className="gh-row flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-gh-divider px-4 py-3 md:flex-nowrap md:gap-4 md:px-6">
      <span className="gh-num w-11 shrink-0 font-semibold md:w-12">{raceTime(race)}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Trap trap={race.model_trap} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {race.model_pick ?? '—'}
            {stake ? <span className="font-medium text-gh-muted"> · {stake}u bet</span> : null}
          </span>
          <span className="mt-0.5 block truncate text-xs text-gh-muted">{track}</span>
        </span>
      </span>
      <span className="order-1 flex shrink-0 flex-col items-end gap-1 md:hidden">
        <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
        {unitsText && (
          <span className="gh-num text-[13px] font-semibold" style={{ color: unitsColor }} title={unitsTitle}>
            {unitsText}
          </span>
        )}
      </span>
      <span className="order-2 h-0 basis-full md:hidden" aria-hidden="true" />
      <ChanceBar
        chance={skipped ? null : race.win_chance}
        stake={stake ?? 0}
        className="order-3 w-[96px] shrink-0 md:order-none md:w-[120px]"
      />
      <span
        className={`order-3 shrink-0 text-[13px] md:order-none md:inline-block md:w-[64px] md:text-right ${price ? '' : 'hidden'}`}
        title="First bet365 price"
      >
        <span className="text-xs text-gh-faint md:sr-only">bet365 </span>
        <span className={`gh-num font-semibold ${price ? 'text-gh-ink' : 'text-gh-faint'}`}>{price ?? '—'}</span>
      </span>
      <span className="order-3 min-w-0 flex-1 truncate text-gh-soft md:order-none md:basis-[180px]">
        <span className="text-xs text-gh-faint md:hidden">Winner </span>
        {race.winner_trap ? `T${race.winner_trap} ${race.winner ?? ''}` : '—'}
      </span>
      <span className="hidden w-[110px] shrink-0 text-right md:inline-block">
        <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
      </span>
      <span
        className="gh-num hidden w-[72px] shrink-0 text-right text-[13px] font-semibold md:inline-block"
        style={{ color: unitsColor }}
        title={unitsText ? unitsTitle : undefined}
      >
        {unitsText}
      </span>
    </div>
  )
}

// Every race the model picked today, after the totals for every pick. races is today's live gh_races (null while
// loading); bets gives our stakes; pickDays is gh_days' live days, for the totals.
export default function RacesTab({ races, error, bets, pickDays, pickDaysError, today, now }) {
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
    <>
      <PickTotals days={pickDays} error={pickDaysError} today={today} />
      <Panel className="py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 md:px-6">
          <h2 className="gh-display text-[26px] leading-none font-extrabold">All races today</h2>
          {races && list.length > 0 && <span className="text-[13px] text-gh-muted">{summary}</span>}
          <label className="flex w-full items-center gap-2 text-[13px] text-gh-muted sm:ml-auto sm:w-auto">
            Search
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setShown(PAGE)
              }}
              placeholder="Dog or track"
              className="min-h-9 w-full min-w-0 rounded-lg border border-gh-edge bg-gh-field px-2.5 text-[13px] text-gh-ink outline-none focus:border-gh-accent sm:w-44"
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

        {error && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-red md:px-6">Couldn't load today's races: {error}.</p>}
        {!error && !races && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-muted md:px-6">Loading today's races…</p>}
        {!error && races && list.length === 0 && (
          <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-muted md:px-6">No races picked yet today. The picks come from about 9am.</p>
        )}

        {list.length > 0 && (
          <>
            <ColumnHeads>
              <span className="w-12">Time</span>
              <span className="flex-1">Model’s pick</span>
              <span className="w-[120px]">Chance</span>
              <span className="w-[64px] text-right">bet365</span>
              <span className="flex-1 basis-[180px]">Winner</span>
              <span className="w-[110px] text-right">Result</span>
              <span className="w-[72px] text-right">Units</span>
            </ColumnHeads>
            {matching.slice(0, shown).map((r) => <RaceRow key={r.race_id} race={r} stake={stakes.get(r.race_id)} now={now} />)}
            {matching.length === 0 && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-muted md:px-6">No races match.</p>}
            {matching.length > shown && (
              <div className="border-t border-gh-divider px-4 py-3.5 md:px-6">
                <button
                  type="button"
                  onClick={() => setShown(shown + PAGE)}
                  className="min-h-9 cursor-pointer rounded-lg border border-gh-edge px-3.5 text-[13px] font-semibold text-gh-ink hover:bg-gh-hover"
                >
                  Show more ({count(matching.length - shown)} left)
                </button>
              </div>
            )}
          </>
        )}
      </Panel>
    </>
  )
}
