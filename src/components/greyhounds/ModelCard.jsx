import Card from '../Card'
import { BET_RULE, count, shortDay, trainedRange, unitsText } from '../../lib/greyhounds'
import { Strong } from '../health/parts'

// What the live model uses, how its bet rule did before going live, and the ground rules.
export default function ModelCard({ model }) {
  if (!model) {
    return (
      <Card title="How the model was tested">
        <p className="text-sm text-zinc-400">The model's details appear after the job's first run.</p>
      </Card>
    )
  }
  const bet = model.bet_test
  const skipAt = Math.round((model.min_coverage ?? 0.5) * 100)
  const v4 = model.version === 'v4'

  return (
    <Card title="How the model was tested">
      <div className="flex max-w-3xl flex-col gap-3 text-sm text-zinc-300">
        <p>
          The model{model.label ? `, ${model.label},` : ''} gives each dog a win chance from its form: race times and sectionals, early pace,
          race comments, recent finishes, days since its last run, and its trap and trainer records.
          {v4 && ' This version also uses the trap, track, distance and grade, and each dog\'s age, sex, sire and time since a bitch\'s last season.'}{' '}
          It never sees a price, and it backs the dog with the best chance. It uses <Strong>{count(model.features)}</Strong> measures and was
          trained on races from <Strong>{trainedRange(model.trained)}</Strong>.
        </p>
        {v4 && bet?.bets > 0 && (
          <p>
            <Strong>Tested before going live.</Strong> From {shortDay(bet.from)} to {shortDay(bet.to)} 2026, each month was picked by a copy
            trained only on races before it. The bet rule ({BET_RULE.one} or more win chance is 1 unit, {BET_RULE.two} or more is 2 units) made{' '}
            <Strong>{unitsText(bet.bf_sp)}</Strong> at Betfair SP and {unitsText(bet.bookie_sp)} at bookmaker SP, from {count(bet.bets)} bets
            and {count(bet.staked)} units staked. The Bets view has it month by month.
          </p>
        )}
        <ul className="mt-1 flex flex-col gap-2 border-t border-white/10 pt-3 text-zinc-400">
          <li>Only form from before each race is used. Each replay day was picked by a model whose training ended before that day.</li>
          <li>
            Races where fewer than {skipAt === 50 ? 'half' : `${skipAt}%`} of the dogs have form at the track and distance are skipped, and left
            out of every total.
          </li>
          <li>
            Live picks count from {shortDay(model.live_start ?? '2026-12-10')}.
            {model.test_days?.length ? ` ${model.test_days.map(shortDay).join(', ')}: test day, not counted.` : ''} Replays are never added
            to the live totals.
          </li>
        </ul>
      </div>
    </Card>
  )
}
