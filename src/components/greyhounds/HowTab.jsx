import { BET_RULE, NEXT_RETRAIN, count, shortDay, trainedRange, ukDay } from '../../lib/greyhounds'
import { C, CardLabel, Panel, plColor, useMoney } from './ui'

const monthName = (m, style) => new Intl.DateTimeFormat('en-GB', { month: style, timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))

function Explainer({ title, children }) {
  return (
    <Panel as="article" className="p-[22px]">
      <CardLabel tone="accent" as="h3">{title}</CardLabel>
      <p className="mt-3 max-w-[65ch] leading-relaxed text-gh-soft">{children}</p>
    </Panel>
  )
}

const B = ({ children }) => <strong className="font-semibold text-gh-ink">{children}</strong>

// "v4.1 (two years)" -> "v4.1"
const shortLabel = (model) => (model?.label || model?.version || '').match(/^v[\d.]+/)?.[0] ?? model?.label ?? 'The model'

// The 2026 walk-forward test, month by month (gh_model.info.bet_test, from model_v4_test.json).
function TestTable({ test }) {
  const { pl, stake } = useMoney()
  const best = Math.max(...test.months.map((m) => Math.abs(Number(m.bf_sp) || 0)), 1)
  // a phone drops the Staked column so the rest fit
  const grid = 'grid grid-cols-[minmax(0,1fr)_2.5rem_2.5rem_4.75rem_4.75rem] items-center gap-2 text-xs md:grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_5rem_minmax(0,2fr)_6rem] md:gap-4 md:text-[13px]'
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">The 2026 test, month by month</h2>
        <p className="mt-1.5 text-[13px] text-gh-muted">
          Each month picked by a model trained only on races before it. No handicap races (HC or HP).
          {test.bf_sp_to && ` December runs to ${shortDay(test.bf_sp_to)}, where Betfair’s historic files end.`}
        </p>
      </div>
      <div role="table" aria-label="The 2026 test, in units">
        <div role="row" className={`${grid} border-t border-gh-divider px-4 py-2 text-xs font-semibold text-gh-faint md:px-6`}>
          <span role="columnheader">Month</span>
          <span role="columnheader" className="text-right">Bets</span>
          <span role="columnheader" className="text-right">Won</span>
          <span role="columnheader" className="hidden text-right md:block">Staked</span>
          <span role="columnheader" className="text-right md:text-left">Betfair SP</span>
          <span role="columnheader" className="text-right">Bookmaker SP</span>
        </div>
        {test.months.map((m) => {
          const bf = Number(m.bf_sp)
          return (
            <div role="row" key={m.month} className={`${grid} gh-row gh-num border-t border-gh-divider px-4 py-[11px] md:px-6`}>
              <span role="rowheader" className="font-sans font-semibold">
                <span className="md:hidden">{monthName(m.month, 'short')}</span>
                <span className="hidden md:inline">{monthName(m.month, 'long')}</span>
              </span>
              <span role="cell" className="text-right">{count(m.bets)}</span>
              <span role="cell" className="text-right">{count(m.won)}</span>
              <span role="cell" className="hidden text-right md:block">{stake(m.staked)}</span>
              <span role="cell" className="flex items-center justify-end gap-2.5 md:justify-start">
                <span
                  className="hidden h-2 shrink-0 rounded-[4px] md:inline-block"
                  style={{ width: `${Math.round((Math.abs(bf) / best) * 140)}px`, background: bf >= 0 ? C.accent : C.red }}
                  aria-hidden="true"
                />
                <span className="font-semibold" style={{ color: plColor(bf) }}>{pl(bf)}</span>
              </span>
              <span role="cell" className="text-right font-semibold" style={{ color: plColor(Number(m.bookie_sp)) }}>{pl(Number(m.bookie_sp))}</span>
            </div>
          )
        })}
        <div role="row" className={`${grid} gh-num border-t border-gh-edge px-4 py-[13px] font-bold md:px-6`}>
          <span role="rowheader" className="font-sans">All</span>
          <span role="cell" className="text-right">{count(test.bets)}</span>
          <span role="cell" className="text-right">{count(test.won)}</span>
          <span role="cell" className="hidden text-right md:block">{stake(test.staked)}</span>
          <span role="cell" className="text-right md:text-left" style={{ color: plColor(Number(test.bf_sp)) }}>{pl(Number(test.bf_sp))}</span>
          <span role="cell" className="text-right" style={{ color: plColor(Number(test.bookie_sp)) }}>{pl(Number(test.bookie_sp))}</span>
        </div>
      </div>
    </Panel>
  )
}

export default function HowTab({ model }) {
  const test = model?.bet_test
  const v4 = model?.version === 'v4'
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Explainer title="The rule">
          The model gives every dog a win chance from form only, before any price is seen. Its top pick is a bet at{' '}
          <B>{BET_RULE.one} or more (1 unit)</B> or <B>{BET_RULE.two} or more (2 units)</B>. Races where under half the dogs have form are never
          bets. <B>Handicap races (graded HC or HP) aren’t covered</B>: no picks and no bets, and the live record starts from 10 Dec without
          them.
        </Explainer>
        <Explainer title="The prices">
          <B>bet365</B>: the first price seen via MoviOdds; a winner pays the bigger of that and the bookmaker SP (BOG). <B>Bookmaker SP</B>:
          every bet’s, won or lost, from bet365 on the day, then GBGB’s official SP next morning. Betfair SP appears only in the 2026 test, from
          Betfair’s historic files.
        </Explainer>
        <Explainer title="The model">
          {shortLabel(model)}
          {model?.trained ? `, trained on GBGB results from ${trainedRange(model.trained)}` : ''}:{' '}
          {v4
            ? 'times, sectionals, race comments, trap, track, distance, grade, trainer and trap records, and each dog’s age, sex and sire.'
            : 'times, sectionals, early pace, race comments, recent finishes, days since its last run, and trainer and trap records.'}
          {model?.features ? ` ${count(model.features)} measures in all.` : ''}
          {NEXT_RETRAIN >= ukDay() && (
            <>
              {' '}Next retrain: <B>{shortDay(NEXT_RETRAIN)} {NEXT_RETRAIN.slice(0, 4)}</B>, by hand on the Mac (it isn’t automatic).
            </>
          )}
        </Explainer>
      </div>
      {test?.months?.length > 0 && <TestTable test={test} />}
    </div>
  )
}
