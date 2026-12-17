import { RULE, count, dayName, dayWithYear, nextRetrain, pickLabel, shortDay, ukClock } from '../../lib/horses'
import { CardLabel, Panel, Tile, plColor, useMoney } from '../greyhounds/ui'

function Explainer({ title, children }) {
  return (
    <Panel as="article" className="p-[22px]">
      <CardLabel tone="accent" as="h3">{title}</CardLabel>
      <div className="mt-3 max-w-[65ch] space-y-2.5 leading-relaxed text-gh-soft">{children}</div>
    </Panel>
  )
}

const B = ({ children }) => <strong className="font-semibold text-gh-ink">{children}</strong>

// The research backtest (~/horses/HORSES_SPEC.md): walk-forward, Sept 2020 to Dec 2026, with an estimated bet365
// early price, because there was no real bet365 history. What the live bets are measured against.
function Backtest() {
  const { pl } = useMoney()
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">What the backtest expects</h2>
        <p className="mt-1.5 max-w-[72ch] text-[13px] text-gh-muted">
          A walk-forward test from September 2020 to December 2026: each day picked by a model trained only on the races before it. There was no
          real bet365 price history, so it used an estimated early price with Best Odds Guaranteed. The live bets are the real test of that
          price, which is why every snapshot is logged. Each finished day is then replayed at every snapshot, as if the picks had been made
          then, for the “Best pick time” table on the Prices tab.
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5 px-4 pb-4 md:px-6">
        <Tile label="Bets a racing day" value="about 2.2" />
        <Tile label="Since 2020, as staked" value={pl(964)} color={plColor(964)} />
        <Tile wide label="Biggest drop from a high, as staked" value={pl(-83)} color={plColor(-83)} />
        <Tile label="Since 2020, 1u e/w" value={pl(779)} color={plColor(779)} />
        <Tile label="2026, 1u e/w" value={pl(116)} color={plColor(116)} />
      </div>
      <p className="border-t border-gh-divider px-4 py-3 text-xs text-gh-muted md:px-6">
        As staked is the live staking: 2u each-way when value is over {RULE.two.toFixed(2)}, else 1u. At 1u each-way on every pick it was up
        in all 7 seasons and 55 of 76 months, its biggest drop from a high was {pl(-66)}, and 2026 was 522 bets. About 2.5 bets a day in winter and
        1.8 in summer, and about 1 day in 4 has none. At bookmaker SP the same bets lose: the early price is what makes it pay.
      </p>
    </Panel>
  )
}

// horses/picks.py's reasons for skipping a race, as words after a count of races.
const WHY = {
  'a runner without a Betfair price': 'with a runner unpriced on Betfair',
  'no Sporting Life card': 'without a Sporting Life card',
  'not a jumps race to the model': 'not jumps races to the model',
  'off before the picks were made': 'already off',
  'runners differ (Betfair and Sporting Life)': 'where Betfair and Sporting Life had different runners',
}
const skippedText = (skipped) =>
  Object.entries(skipped ?? {})
    .filter(([, n]) => Number(n) > 0)
    .map(([why, n]) => (WHY[why] ? `${count(n)} ${WHY[why]}` : `${count(n)}: ${why}`))
    .join(' · ')

// Each pick time's run: what it saw and what it skipped, newest first.
function PickRuns({ runs, error }) {
  const list = (runs ?? []).slice(0, 14)
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">The pick runs</h2>
        <p className="mt-1.5 max-w-[72ch] text-[13px] text-gh-muted">
          Each run reads the bet365 and Betfair prices at its pick time and Sporting Life’s cards. A race is scored only when every runner has a
          Betfair price.
        </p>
      </div>
      {error && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-red md:px-6">Couldn't load the runs: {error}.</p>}
      {!error && runs && list.length === 0 && (
        <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-muted md:px-6">No runs yet. The first is at 09:30.</p>
      )}
      {list.length > 0 && (
        <table className="w-full border-t border-gh-divider text-[13px]">
          <thead>
            <tr className="text-xs text-gh-faint">
              <th scope="col" className="px-4 py-2 text-left font-semibold md:px-6">Run</th>
              <th scope="col" className="hidden px-2 py-2 text-right font-semibold sm:table-cell">Races</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Scored</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Bets</th>
              <th scope="col" className="hidden py-2 pr-4 pl-2 text-left font-semibold md:table-cell md:pr-6">Skipped</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={`${r.day}-${r.pick_time}`} className="gh-row border-t border-gh-divider align-top">
                <th scope="row" className="px-4 py-2.5 text-left font-semibold md:px-6">
                  {dayName(r.day)} · <span className="gh-num">{pickLabel(r.pick_time)}</span>
                  <span className="mt-0.5 block text-xs font-normal text-gh-muted">
                    made <span className="gh-num">{ukClock(r.made_at)}</span>
                    {r.price_label && r.price_label !== r.pick_time ? ` · prices from ${pickLabel(r.price_label)}` : ''}
                    {r.note ? ` · ${r.note}` : ''}
                    {skippedText(r.skipped) && <span className="md:hidden"> · skipped {skippedText(r.skipped)}</span>}
                  </span>
                </th>
                <td className="gh-num hidden px-2 py-2.5 text-right text-gh-soft sm:table-cell">{count(r.races)}</td>
                <td className="gh-num px-2 py-2.5 text-right text-gh-soft">{count(r.races_scored)}</td>
                <td className="gh-num px-2 py-2.5 text-right font-semibold">{count(r.picks)}</td>
                <td className="hidden py-2.5 pr-4 pl-2 text-xs text-gh-muted md:table-cell md:pr-6">{skippedText(r.skipped) || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

export default function HowTab({ runs, runsError, modelThrough }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Explainer title="The rule">
          <p>
            At <B>09:30</B> the model scores every runner in every GB jumps race. A horse is a bet when a 1u each-way bet at
            bet365’s price is worth more than it costs (its <B>value</B> is above 0), its Betfair price is between {RULE.lo} and {RULE.hi}, and
            the race pays places.
          </p>
          <p>
            Value over {RULE.two.toFixed(2)} is <B>2u each-way</B>, otherwise <B>1u each-way</B>. Confidence is a point out of 10 for each{' '}
            {RULE.perPoint.toFixed(2)} of value.
          </p>
        </Explainer>
        <Explainer title="The prices">
          <p>
            <B>bet365 · BOG</B>: the price at the pick time’s snapshot (via MoviOdds). A winner or placed horse is paid at the bookmaker SP
            when that’s bigger (Best Odds Guaranteed). The places are bet365’s standard terms for the field at the off.
          </p>
          <p>
            <B>Bookmaker SP</B> is the same bet at SP, and <B>Betfair SP · win part</B> the win half alone, less 5% commission. Both are only
            there to compare. A runner that comes out after the pick is flagged for Rule 4 but nothing is taken off.
          </p>
        </Explainer>
        <Explainer title="The model">
          <p>
            Two LightGBM models, for the win and the place, that start from the Betfair market’s view of each horse and correct it from form,
            ratings, speed figures, trainer and jockey form and the race itself.
          </p>
          <p>
            Retrained on the 1st of each month on every GB jumps race since 2018
            {modelThrough ? <>; the current ones are trained to <B>{shortDay(modelThrough)}</B></> : ''}. The picks only load them.
            {' '}Next retrain: <B>{dayWithYear(nextRetrain())}</B>, automatically.
          </p>
        </Explainer>
      </div>
      <Backtest />
      <PickRuns runs={runs} error={runsError} />
    </div>
  )
}
