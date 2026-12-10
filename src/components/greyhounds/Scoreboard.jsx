import Card from '../Card'
import { AnimatedNumber } from '../motion'
import { count, races, signed, spDueText } from '../../lib/greyhounds'
import { formatGBP } from '../../utils/format'
import { Figure } from './parts'

function Tile({ title, s, note, empty }) {
  return (
    <Card title={title} className="h-full">
      {s.n ? (
        <>
          <div className="text-2xl font-semibold text-zinc-100 tabular-nums">{signed(s.pl)}</div>
          <div className="mt-1 text-sm text-zinc-300">
            {count(s.wins)} won from {races(s.n)}
          </div>
          <div className="mt-1 text-xs text-zinc-400">{note}</div>
        </>
      ) : (
        <p className="text-sm text-zinc-400">{empty}</p>
      )}
    </Card>
  )
}

// The model's profit at £1 a race, with the favourite and Racing Post beside it.
export default function Scoreboard({ total, kind, label }) {
  const { model, fav, rp } = total
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
      <Card
        title="Model"
        className="col-span-2 !border-neon-green/40 bg-gradient-to-br from-neon-green/25 to-neon-green/5 !shadow-[0_16px_40px_-12px_rgba(0,230,118,0.25)]"
        titleClassName="!text-neon-green"
      >
        <AnimatedNumber value={model.pl} showSign pence className="block text-4xl font-bold tracking-tight text-white sm:text-5xl" />
        <div className="mt-1 text-sm text-white/90">
          £1 on each of {races(model.n)} at SP · {label}
          {total.spDue > 0 && <span className="block">{spDueText(total.spDue)}, counted £0 until then</span>}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-4">
          <Figure label="Won" value={count(model.wins)} note={`of ${races(model.n)}`} />
          <Figure label="Returned" value={formatGBP(model.n + model.pl, { pence: true })} note={`from £${count(model.n)} staked`} />
          <Figure label="Skipped" value={count(total.skipped)} note="Too little form" />
        </div>
      </Card>
      <Tile title="Favourite" s={fav} note="On the same races as the model" empty="No favourites in this period." />
      <Tile
        title="Racing Post"
        s={rp}
        note={`${count(rp.n)} race${rp.n === 1 ? '' : 's'} with a Racing Post pick`}
        empty={kind === 'replay' ? 'Replays have no Racing Post picks.' : 'No Racing Post picks yet. They only come on days its site can be read.'}
      />
    </div>
  )
}
