import Card from '../Card'
import { Legend, Note } from '../health/parts'
import { BANDS, BET_RULE, BSP_COMMISSION, count, percent, races, shortDay, signed } from '../../lib/greyhounds'
import { formatGBP } from '../../utils/format'
import { ghTheme } from './ghTheme'
import { Figure, SplitBar, TrialBadge } from './parts'

// The model's results by its own win chance. The top band is the rule on trial.
export function BandsCard({ bands }) {
  const t = ghTheme
  const biggest = Math.max(1, ...BANDS.map((b) => Math.abs(bands[b.key].roi ?? 0)), Math.abs(bands.highFav.roi ?? 0))
  const fav = bands.highFav
  const trial = BANDS.some((b) => b.trial)
  return (
    <Card title="Best picks" className="h-full">
      <Note>How the model did by its win chance for the dog it picked. Bars show ROI: losses go left, profits right.</Note>
      <ul className="flex flex-col gap-3">
        {BANDS.map((b) => {
          const s = bands[b.key]
          return (
            <li key={b.key} className={b.trial ? '-mx-3 rounded-xl border border-neon-yellow/35 bg-neon-yellow/[0.06] px-3 py-2.5' : 'py-1'}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium text-zinc-100">
                  {b.label}
                  {b.trial && <TrialBadge className="ml-2">Rule on trial</TrialBadge>}
                </span>
                <span className="font-semibold text-zinc-100 tabular-nums">{s.n ? signed(s.pl) : '—'}</span>
              </div>
              <SplitBar value={s.roi} biggest={biggest} won={t.won} lost={t.lost} label={`${b.label}: ROI ${percent(s.roi, true)}`} />
              <div className="mt-1 text-xs text-zinc-400">
                {s.n ? `${races(s.n)} · ${percent(s.strike)} won · ROI ${percent(s.roi, true)}` : 'No races'}
              </div>
            </li>
          )
        })}
      </ul>
      {fav.n > 0 && (
        <p className="mt-4 text-sm text-zinc-300">
          The favourite in those same {count(fav.n)} races: {percent(fav.strike)} won, ROI{' '}
          <span className="font-semibold text-zinc-100">{percent(fav.roi, true)}</span>.
        </p>
      )}
      {trial && (
        <p className="mt-2 text-xs text-zinc-400">
          The {BET_RULE.minChance}% line was chosen after looking at the replays, so it isn't proven until live races back it up. The Bets view
          follows it bet by bet.
        </p>
      )}
    </Card>
  )
}

function SpPair({ label, sp, bf, showCount }) {
  const d = bf.pl - sp.pl
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-zinc-100">
        {label}
        {showCount && sp.n > 0 && <span className="font-normal text-zinc-400"> · {races(sp.n)}</span>}
      </h3>
      {sp.n ? (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Figure label="Bookmaker SP" value={signed(sp.pl)} note={`ROI ${percent(sp.roi, true)}`} />
            <Figure label="Betfair SP" value={signed(bf.pl)} note={`ROI ${percent(bf.roi, true)}`} />
          </div>
          <p className="mt-2 text-sm text-zinc-300">
            {Math.abs(d) < 0.005
              ? 'The same at both prices.'
              : `Betfair SP was ${formatGBP(Math.abs(d), { pence: true })} ${d > 0 ? 'better' : 'worse'}.`}
          </p>
        </>
      ) : (
        <p className="text-sm text-zinc-400">No races with both prices yet.</p>
      )}
    </div>
  )
}

// The same bets at the bookmakers' SP and at Betfair SP, for the model and the favourite.
// Replays get their Betfair SP from Betfair's historic data, which runs to bspTo.
export function BspCard({ bsp, kind, bspTo }) {
  const { model, modelSp, fav, favSp } = bsp
  const replay = kind === 'replay'
  const until = bspTo ? `, which runs to ${shortDay(bspTo)}` : ''
  if (!model.n && !fav.n) {
    return (
      <Card title="Bookmaker SP or Betfair SP">
        <p className="text-sm text-zinc-400">
          {replay
            ? `No replays in this period have a Betfair SP. Replays get theirs from Betfair's historic data${until}.`
            : "No races yet with both an official result and a Betfair SP. The official result, with the bookmakers' SP, comes the morning after each race."}
        </p>
      </Card>
    )
  }
  const same = model.n === fav.n
  const on = same ? ` on the ${races(model.n)}` : ''
  return (
    <Card title="Bookmaker SP or Betfair SP">
      <Note>
        {replay
          ? `£1 a pick${on} with a Betfair SP for the dog, from Betfair's historic data${until}.`
          : `£1 a pick${on} with an official result and a Betfair SP for the dog.`}{' '}
        Betfair SP takes {BSP_COMMISSION}% commission off winnings.
      </Note>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <SpPair label="Model" sp={modelSp} bf={model} showCount={!same} />
        <SpPair label="Favourite" sp={favSp} bf={fav} showCount={!same} />
      </div>
    </Card>
  )
}

// What the model's dogs would have paid at their first Betfair price, against SP.
export function PriceCard({ atOpen, atSp, moves, kind }) {
  const t = ghTheme
  const moved = moves.shortened + moves.steady + moves.drifted
  if (!atOpen.n) {
    return (
      <Card title="Opening price against SP" className="h-full">
        <p className="text-sm text-zinc-400">
          {kind === 'replay'
            ? 'Replays have no opening prices: those are only recorded for live races.'
            : 'No settled races with an opening price yet. Betfair prices are recorded every 15 minutes before each race.'}
        </p>
      </Card>
    )
  }
  const diff = atOpen.pl - atSp.pl
  const parts = [
    { key: 'shortened', label: 'Shortened', color: t.won },
    { key: 'steady', label: 'Steady', color: t.steady },
    { key: 'drifted', label: 'Drifted', color: t.lost },
  ]
  return (
    <Card title="Opening price against SP" className="h-full">
      <Note>£1 on the model's dog in the {races(atOpen.n)} where it had a Betfair opening price.</Note>
      <div className="grid grid-cols-2 gap-4">
        <Figure label="At the opening price" value={signed(atOpen.pl)} note={`ROI ${percent(atOpen.roi, true)}`} />
        <Figure label="At SP" value={signed(atSp.pl)} note={`ROI ${percent(atSp.roi, true)}`} />
      </div>
      <p className="mt-3 text-sm text-zinc-300">
        {Math.abs(diff) < 0.005
          ? 'Both come to the same.'
          : `Taking the opening price would have been ${formatGBP(Math.abs(diff), { pence: true })} ${diff > 0 ? 'better' : 'worse'} than SP.`}
      </p>
      {moved > 0 && (
        <>
          <h3 className="mt-5 mb-2 text-sm font-semibold text-zinc-100">Did the model's dogs shorten or drift?</h3>
          <div className="flex h-4 gap-0.5 overflow-hidden rounded-md" role="img" aria-label={parts.map((p) => `${p.label} ${moves[p.key]}`).join(', ')}>
            {parts.filter((p) => moves[p.key] > 0).map((p) => <div key={p.key} style={{ flexGrow: moves[p.key], background: p.color }} />)}
          </div>
          <Legend items={parts.map((p) => ({ kind: 'bar', color: p.color, label: `${p.label} ${count(moves[p.key])} (${percent((moves[p.key] / moved) * 100)})` }))} />
          <p className="mt-2 text-xs text-zinc-400">
            Against its Betfair SP, out of {races(moved)} with both prices. Shortened means the price came in: money came for the dog.
          </p>
        </>
      )}
    </Card>
  )
}
