import { useState } from 'react'
import {
  RESULT_SPLITS, betCounts, betMonths, biggestDrop, count, countsText, isSettled, per100, priceTotals, shortDay, splitBets,
} from '../../lib/greyhounds'
import { C, Panel, Segmented, Tile, plColor, useMoney } from './ui'

const monthName = (m, style) => new Intl.DateTimeFormat('en-GB', { month: style, year: style === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
const plOrNull = (t) => (t.n ? t.pl : null)

// The headline figures for every settled bet, at bet365 (Best Odds Guaranteed) and at bookmaker SP.
function Summary({ bets, start }) {
  const { pl, stake } = useMoney()
  const t = priceTotals(bets)
  const drop = biggestDrop(bets, 'b365')
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">Results since {shortDay(start)}</h2>
        <p className="gh-num mt-1 text-[13px] text-gh-muted">{countsText(betCounts(bets))}</p>
      </div>
      <div className="flex flex-wrap gap-2.5 px-4 pb-4 md:px-6">
        <Tile label="Won" value={`${count(t.b365.won)} of ${count(t.b365.n)}`} />
        <Tile label="Staked" value={stake(t.b365.staked)} />
        <Tile label="bet365 · BOG" value={pl(plOrNull(t.b365))} color={plColor(plOrNull(t.b365))} />
        <Tile label="Per 100 bets" value={pl(per100(t.b365))} color={plColor(per100(t.b365))} />
        <Tile label="Bookmaker SP" value={pl(plOrNull(t.bookie))} color={plColor(plOrNull(t.bookie))} />
        <Tile
          wide
          label="Biggest drop from a high"
          value={drop.units ? pl(-drop.units) : '—'}
          color={drop.units ? C.red : C.faint}
          note={drop.units ? `over ${count(drop.bets)} bet${drop.bets === 1 ? '' : 's'}` : null}
        />
      </div>
    </Panel>
  )
}

// The bets split by stake, track or grade, with a rate per 100 bets so groups of different sizes compare.
function SplitCard({ bets }) {
  const { pl, stake } = useMoney()
  const [by, setBy] = useState('stake')
  const split = RESULT_SPLITS.find((s) => s.value === by)
  const groups = splitBets(bets.filter(isSettled), split).map((g) => ({ ...g, t: priceTotals(g.bets) }))
  const num = 'gh-num px-2 py-2.5 text-right text-gh-soft'
  const money = (v, n) => (n ? pl(v) : '—')
  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">By {split.label.toLowerCase()}</h2>
        <div className="ml-auto">
          <Segmented small label="Split by" items={RESULT_SPLITS.map((s) => ({ value: s.value, label: s.label }))} value={by} onChange={setBy} />
        </div>
      </div>
      {groups.length === 0 && <p className="border-t border-gh-divider px-4 py-5 text-sm text-gh-muted md:px-6">Nothing settled yet.</p>}
      {groups.length > 0 && (
        // phones: each group on its own lines
        <ul className="border-t border-gh-divider text-[13px] md:hidden">
          {groups.map((g) => (
            <li key={g.value} className="border-t border-gh-divider px-4 py-3 first:border-t-0">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold">{g.name}</span>
                  <span className="mt-0.5 block text-xs text-gh-muted">
                    {count(g.t.b365.n)} bets · {count(g.t.b365.won)} won · {stake(g.t.b365.staked)} staked
                  </span>
                </span>
                <span className="gh-num shrink-0 font-semibold" style={{ color: plColor(plOrNull(g.t.b365)) }}>{money(g.t.b365.pl, g.t.b365.n)}</span>
              </div>
              <div className="gh-num mt-1.5 flex flex-wrap gap-x-3 text-xs text-gh-muted">
                <span>{money(per100(g.t.b365), g.t.b365.n)} per 100 bets</span>
                <span>SP {money(g.t.bookie.pl, g.t.bookie.n)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {groups.length > 0 && (
        <table className="hidden w-full border-t border-gh-divider text-[13px] md:table">
          <thead>
            <tr className="text-xs text-gh-faint">
              <th scope="col" className="px-4 py-2 text-left font-semibold md:px-6"><span className="sr-only">{split.label}</span></th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Bets</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Won</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Staked</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">bet365 · BOG</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Per 100 bets</th>
              <th scope="col" className="py-2 pr-4 pl-2 text-right font-semibold md:pr-6">Bookmaker SP</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.value} className="gh-row border-t border-gh-divider">
                <th scope="row" className="px-4 py-2.5 text-left font-semibold whitespace-nowrap md:px-6">{g.name}</th>
                <td className={num}>{count(g.t.b365.n)}</td>
                <td className={num}>{count(g.t.b365.won)}</td>
                <td className={num}>{stake(g.t.b365.staked)}</td>
                <td className="gh-num px-2 py-2.5 text-right font-semibold" style={{ color: plColor(plOrNull(g.t.b365)) }}>{money(g.t.b365.pl, g.t.b365.n)}</td>
                <td className={num}>{money(per100(g.t.b365), g.t.b365.n)}</td>
                <td className="gh-num py-2.5 pr-4 pl-2 text-right md:pr-6" style={{ color: plColor(plOrNull(g.t.bookie)) }}>{money(g.t.bookie.pl, g.t.bookie.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

// Month by month: bets, won, staked and the units at each price.
function MonthTable({ bets }) {
  const { pl, stake } = useMoney()
  const months = betMonths(bets.filter(isSettled)).map((m) => ({ ...m, t: priceTotals(m.bets) }))
  if (!months.length) return null
  const all = priceTotals(bets)
  const best = Math.max(...months.map((m) => Math.abs(m.t.b365.pl)), 1)
  // a phone drops the Staked column so the rest fit
  const grid =
    'grid grid-cols-[minmax(0,1fr)_2.25rem_2.25rem_4.5rem_4.5rem] items-center gap-2 text-xs md:grid-cols-[minmax(0,1fr)_4rem_4rem_5rem_minmax(0,2fr)_6rem] md:gap-4 md:text-[13px]'
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">Month by month</h2>
      </div>
      <div role="table" aria-label="Month by month, in units">
        <div role="row" className={`${grid} border-t border-gh-divider px-4 py-2 text-xs font-semibold text-gh-faint md:px-6`}>
          <span role="columnheader">Month</span>
          <span role="columnheader" className="text-right">Bets</span>
          <span role="columnheader" className="text-right">Won</span>
          <span role="columnheader" className="hidden text-right md:block">Staked</span>
          <span role="columnheader" className="text-right md:text-left">bet365 · BOG</span>
          <span role="columnheader" className="text-right">Bookmaker SP</span>
        </div>
        {months.map((m) => (
          <div role="row" key={m.month} className={`${grid} gh-row gh-num border-t border-gh-divider px-4 py-[11px] md:px-6`}>
            <span role="rowheader" className="font-sans font-semibold">
              <span className="md:hidden">{monthName(m.month, 'short')}</span>
              <span className="hidden md:inline">{monthName(m.month, 'long')}</span>
            </span>
            <span role="cell" className="text-right">{count(m.t.b365.n)}</span>
            <span role="cell" className="text-right">{count(m.t.b365.won)}</span>
            <span role="cell" className="hidden text-right md:block">{stake(m.t.b365.staked)}</span>
            <span role="cell" className="flex items-center justify-end gap-2.5 md:justify-start">
              <span
                className="hidden h-2 shrink-0 rounded-[4px] md:inline-block"
                style={{ width: `${Math.round((Math.abs(m.t.b365.pl) / best) * 140)}px`, background: m.t.b365.pl >= 0 ? C.green : C.red }}
                aria-hidden="true"
              />
              <span className="font-semibold" style={{ color: plColor(plOrNull(m.t.b365)) }}>{m.t.b365.n ? pl(m.t.b365.pl) : '—'}</span>
            </span>
            <span role="cell" className="text-right font-semibold" style={{ color: plColor(plOrNull(m.t.bookie)) }}>{m.t.bookie.n ? pl(m.t.bookie.pl) : '—'}</span>
          </div>
        ))}
        <div role="row" className={`${grid} gh-num border-t border-gh-edge px-4 py-[13px] font-bold md:px-6`}>
          <span role="rowheader" className="font-sans">All</span>
          <span role="cell" className="text-right">{count(all.b365.n)}</span>
          <span role="cell" className="text-right">{count(all.b365.won)}</span>
          <span role="cell" className="hidden text-right md:block">{stake(all.b365.staked)}</span>
          <span role="cell" className="text-right md:text-left" style={{ color: plColor(plOrNull(all.b365)) }}>{all.b365.n ? pl(all.b365.pl) : '—'}</span>
          <span role="cell" className="text-right" style={{ color: plColor(plOrNull(all.bookie)) }}>{all.bookie.n ? pl(all.bookie.pl) : '—'}</span>
        </div>
      </div>
    </Panel>
  )
}

// The Results tab: the live bets added up, split by stake, track or grade, then month by month.
export default function ResultsTab({ bets, error, start }) {
  if (error) return <p className="text-sm text-gh-red">Couldn't load the bets: {error}.</p>
  if (!bets) return <p className="text-sm text-gh-muted">Loading the results…</p>
  if (!bets.some(isSettled)) {
    return (
      <Panel className="p-[22px]">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">No results yet</h2>
        <p className="mt-1.5 text-[13px] text-gh-muted">The results build up here once a bet has run.</p>
      </Panel>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      <Summary bets={bets} start={start} />
      <SplitCard bets={bets} />
      <MonthTable bets={bets} />
    </div>
  )
}