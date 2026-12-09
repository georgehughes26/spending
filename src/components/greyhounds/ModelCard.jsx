import Card from '../Card'
import { addDays } from '../../lib/health/dates'
import { count, percent, shortDay, trainedRange } from '../../lib/greyhounds'
import { Strong } from '../health/parts'

const ROUND = (v) => (v == null ? '—' : Number(v).toFixed(2))

function Pair({ strike, roi }) {
  return (
    <>
      <span className="block text-zinc-100">{percent(strike)} won</span>
      <span className="block text-xs text-zinc-400">ROI {percent(roi, true)}</span>
    </>
  )
}

// The weekly walk-forward test: each week picked by a model trained only on the weeks before it.
function WeeksTable({ weeks }) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[17rem] text-left text-sm tabular-nums">
        <caption className="sr-only">Each replay week, model against favourite</caption>
        <thead className="text-xs text-zinc-400">
          <tr className="border-b border-white/10">
            <th scope="col" className="px-1 py-2 font-medium">Week from</th>
            <th scope="col" className="px-1 py-2 text-right font-medium">Races</th>
            <th scope="col" className="px-1 py-2 text-right font-medium">Model</th>
            <th scope="col" className="px-1 py-2 text-right font-medium">Favourite</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {weeks.map((w) => (
            <tr key={w.from}>
              <th scope="row" className="px-1 py-2 font-normal text-zinc-300">
                {shortDay(w.from)}
                <span className="block text-xs text-zinc-500">Trained to {shortDay(w.trained?.split(' to ')[1] ?? w.from)}</span>
              </th>
              <td className="px-1 py-2 text-right text-zinc-300">{count(w.races)}</td>
              <td className="px-1 py-2 text-right"><Pair strike={w.strike} roi={w.roi} /></td>
              <td className="px-1 py-2 text-right"><Pair strike={w.fav_strike} roi={w.fav_roi} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// What the tests say, in plain words, worked out from the numbers rather than written in.
function verdict(weeks) {
  const n = weeks.length
  if (!n) return []
  const beatFav = weeks.filter((w) => w.roi > w.fav_roi).length
  const beatMarket = weeks.filter((w) => w.logloss != null && w.market_logloss != null && w.logloss < w.market_logloss).length
  const profit = weeks.filter((w) => w.roi > 0).length
  return [
    `${profit === 0 ? `The model lost money at SP in all ${n} weeks` : `The model made a profit at SP in ${profit} of ${n} weeks`}, and beat the favourite's ROI in ${beatFav} of them.`,
    beatMarket === 0
      ? `In every week, Betfair's prices judged the dogs' chances better than the model did.`
      : `Its win chances beat Betfair's prices in ${beatMarket} of ${n} weeks.`,
  ]
}

export default function ModelCard({ model }) {
  if (!model) {
    return (
      <Card title="How the model was tested">
        <p className="text-sm text-zinc-400">The model's details appear after the job's first run.</p>
      </Card>
    )
  }
  const weeks = model.weeks ?? []
  const test = model.test
  const holdoutEnd = model.holdout_trained?.split(' to ')[1]
  const liveEnd = model.trained?.split(' to ')[1]
  const testFrom = holdoutEnd ? addDays(holdoutEnd, 1) : null
  const testWeek = testFrom && liveEnd ? `${shortDay(testFrom)} to ${shortDay(liveEnd)}` : 'the days after'
  const skipAt = Math.round((model.min_coverage ?? 0.5) * 100)

  return (
    <Card title="How the model was tested">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-3 text-sm text-zinc-300">
          <p>
            The model gives each dog a win chance from its form: race times and sectionals, early pace, recent finishes, days since its
            last run, and its trap and trainer. It backs the dog with the best chance. It uses <Strong>{count(model.features)}</Strong>{' '}
            measures and was last trained on races from <Strong>{trainedRange(model.trained)}</Strong>.
          </p>
          {test && (
            <p>
              <Strong>Held-out test.</Strong> A copy trained on races to {shortDay(holdoutEnd)} was tested on {testWeek}, a week it had
              never seen: {count(test.races)} races, {percent(test.strike)} won, ROI {percent(test.roi, true)}. The favourite in those
              races: {percent(test.fav_strike)} won, ROI {percent(test.fav_roi, true)}.
            </p>
          )}
          {test?.logloss != null && (
            <p>
              <Strong>Against the market.</Strong> Log loss scores how good the win chances are, and lower is better. The model scored{' '}
              {ROUND(test.logloss)} and Betfair's prices {ROUND(test.market_logloss)}.
            </p>
          )}
          {verdict(weeks).map((line) => <p key={line}>{line}</p>)}
          <ul className="mt-1 flex flex-col gap-2 border-t border-white/10 pt-3 text-zinc-400">
            <li>Only form from before each race is used. Each replay day was picked by a model whose training ended before that day.</li>
            <li>Races where fewer than {skipAt}% of the dogs have form are skipped, and left out of every total.</li>
            <li>
              Live picks count from {shortDay(model.live_start ?? '2026-12-10')}.
              {model.test_days?.length ? ` ${model.test_days.map(shortDay).join(', ')}: test day, not counted.` : ''} Replays are never
              added to the live totals.
            </li>
          </ul>
        </div>
        {weeks.length > 0 && (
          <div className="min-w-0">
            <h3 className="mb-1 text-sm font-semibold text-zinc-100">Week by week</h3>
            <p className="mb-2 text-xs text-zinc-400">Retrained each week on everything before it, then tested on that week. £1 at SP on every pick.</p>
            <WeeksTable weeks={weeks} />
          </div>
        )}
      </div>
    </Card>
  )
}
