import Card from '../Card'
import { Note } from '../health/parts'
import { BANDS, BSP_COMMISSION, count, percent, races, shortDay, signed } from '../../lib/greyhounds'
import { formatGBP } from '../../utils/format'
import { ghTheme } from './ghTheme'
import { Figure, SplitBar } from './parts'

// The model's results by its own win chance.
export function BandsCard({ bands }) {
  const t = ghTheme
  const biggest = Math.max(1, ...BANDS.map((b) => Math.abs(bands[b.key].roi ?? 0)), Math.abs(bands.highFav.roi ?? 0))
  const fav = bands.highFav
  return (
    <Card title="Best picks" className="h-full">
      <Note>How the model did by its win chance for the dog it picked. Bars show ROI: losses go left, profits right.</Note>
      <ul className="flex flex-col gap-3">
        {BANDS.map((b) => {
          const s = bands[b.key]
          return (
            <li key={b.key} className="py-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium text-zinc-100">{b.label}</span>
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
