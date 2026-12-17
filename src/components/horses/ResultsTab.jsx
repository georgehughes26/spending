import { useState } from 'react'
import { SPLITS, byMonth, count, isSettled, per100, shortDay, splitBy, totals, worstRun } from '../../lib/horses'
import { C, Panel, Segmented, Tile, plColor, useMoney } from '../greyhounds/ui'

const monthName = (m, style) => new Intl.DateTimeFormat('en-GB', { month: style, year: style === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
const sumOrNull = (t) => (t.n ? t.pl : null)

// The headline figures for every settled bet.
function Summary({ bets, start }) {
  const { pl, stake } = useMoney()
  const bog = totals(bets, 'bog')
  const sp = totals(bets, 'sp')
  const bsp = totals(bets, 'bsp')
  const worst = worstRun(bets, 'bog')
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">Results{start ? ` since ${shortDay(start)}` : ''}</h2>
        <p className="mt-1 max-w-[70ch] text-[13px] text-gh-muted">
          Every settled bet, each-way at bet365 with Best Odds Guaranteed. The same bets at bookmaker SP, and the win part alone at Betfair SP
          less 5%, are there to compare. Placed counts winners too.
          {worst.bets ? ` The worst losing run so far lasted ${count(worst.bets)} bets.` : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5 px-4 pb-4 md:px-6">
        <Tile label="Bets" value={count(bog.n)} />
        <Tile label="Won" value={count(bog.won)} />
        <Tile label="Placed" value={count(bog.placed)} />
        <Tile label="Staked" value={stake(bog.staked)} />
        <Tile label="bet365 · BOG" value={pl(sumOrNull(bog))} color={plColor(sumOrNull(bog))} />
        <Tile label="Bookmaker SP" value={pl(sumOrNull(sp))} color={plColor(sumOrNull(sp))} />
        <Tile label="Betfair SP win" value={pl(sumOrNull(bsp))} color={plColor(sumOrNull(bsp))} />
        <Tile label="Worst losing run" value={worst.units ? pl(-worst.units) : '—'} color={worst.units ? C.red : C.faint} />
      </div>
    </Panel>
  )
}

// The bets split by pick time, stake or race type, with a rate per 100 bets so groups of different sizes compare.
function SplitCard({ bets }) {
  const { pl, stake } = useMoney()
  const [by, setBy] = useState('stake')
  const split = SPLITS.find((s) => s.value === by)
  const groups = splitBy(bets.filter(isSettled), split).map((g) => ({
    ...g,
    bog: totals(g.bets, 'bog'),
    sp: totals(g.bets, 'sp'),
    bsp: totals(g.bets, 'bsp'),
  }))
  const num = 'gh-num px-2 py-2.5 text-right text-gh-soft'
  const money = (v, n) => (n ? pl(v) : '—')
  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">Split by {split.label.toLowerCase()}</h2>
        <div className="ml-auto">
          <Segmented small label="Split by" items={SPLITS.map((s) => ({ value: s.value, label: s.label }))} value={by} onChange={setBy} />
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
                    {count(g.bog.n)} bets · {count(g.bog.won)} won · {count(g.bog.placed)} placed · {stake(g.bog.staked)} staked
                  </span>
                </span>
                <span className="gh-num shrink-0 font-semibold" style={{ color: plColor(sumOrNull(g.bog)) }}>{money(g.bog.pl, g.bog.n)}</span>
              </div>
              <div className="gh-num mt-1.5 flex flex-wrap gap-x-3 text-xs text-gh-muted">
                <span>{money(per100(g.bog), g.bog.n)} per 100 bets</span>
                <span>SP {money(g.sp.pl, g.sp.n)}</span>
                <span>Betfair SP win {money(g.bsp.pl, g.bsp.n)}</span>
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
              <th scope="col" className="px-2 py-2 text-right font-semibold" title="Winners included">Placed</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Staked</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">bet365 · BOG</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Per 100 bets</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Bookmaker SP</th>
              <th scope="col" className="py-2 pr-4 pl-2 text-right font-semibold md:pr-6">Betfair SP · win</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.value} className="gh-row border-t border-gh-divider">
                <th scope="row" className="px-4 py-2.5 text-left font-semibold whitespace-nowrap md:px-6">{g.name}</th>
                <td className={num}>{count(g.bog.n)}</td>
                <td className={num}>{count(g.bog.won)}</td>
                <td className={num}>{count(g.bog.placed)}</td>
                <td className={num}>{stake(g.bog.staked)}</td>
                <td className="gh-num px-2 py-2.5 text-right font-semibold" style={{ color: plColor(sumOrNull(g.bog)) }}>{money(g.bog.pl, g.bog.n)}</td>
                <td className={num}>{money(per100(g.bog), g.bog.n)}</td>
                <td className="gh-num px-2 py-2.5 text-right" style={{ color: plColor(sumOrNull(g.sp)) }}>{money(g.sp.pl, g.sp.n)}</td>
                <td className="gh-num py-2.5 pr-4 pl-2 text-right md:pr-6" style={{ color: plColor(sumOrNull(g.bsp)) }}>{money(g.bsp.pl, g.bsp.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

// Month by month, as the dogs' 2026 test table: bets, won, placed, staked and the units at each price.
function MonthTable({ bets }) {
  const { pl, stake } = useMoney()
  const months = byMonth(bets.filter(isSettled)).map((m) => ({ ...m, bog: totals(m.bets, 'bog'), sp: totals(m.bets, 'sp') }))
  if (!months.length) return null
  const all = { bog: totals(bets, 'bog'), sp: totals(bets, 'sp') }
  const best = Math.max(...months.map((m) => Math.abs(m.bog.pl)), 1)
  // a phone drops the Staked column so the rest fit
  const grid =
    'grid grid-cols-[minmax(0,1fr)_2rem_2rem_2.5rem_4.25rem_4.25rem] items-center gap-1.5 text-xs md:grid-cols-[minmax(0,1fr)_4rem_4rem_4rem_5rem_minmax(0,2fr)_6rem] md:gap-4 md:text-[13px]'
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">Month by month</h2>
        <p className="mt-1.5 text-[13px] text-gh-muted">Placed counts every bet whose place part paid, winners included.</p>
      </div>
      <div role="table" aria-label="Month by month, in units">
        <div role="row" className={`${grid} border-t border-gh-divider px-4 py-2 text-xs font-semibold text-gh-faint md:px-6`}>
          <span role="columnheader">Month</span>
          <span role="columnheader" className="text-right">Bets</span>
          <span role="columnheader" className="text-right">Won</span>
          <span role="columnheader" className="text-right">Placed</span>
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
            <span role="cell" className="text-right">{count(m.bog.n)}</span>
            <span role="cell" className="text-right">{count(m.bog.won)}</span>
            <span role="cell" className="text-right">{count(m.bog.placed)}</span>
            <span role="cell" className="hidden text-right md:block">{stake(m.bog.staked)}</span>
            <span role="cell" className="flex items-center justify-end gap-2.5 md:justify-start">
              <span
                className="hidden h-2 shrink-0 rounded-[4px] md:inline-block"
                style={{ width: `${Math.round((Math.abs(m.bog.pl) / best) * 140)}px`, background: m.bog.pl >= 0 ? C.accent : C.red }}
                aria-hidden="true"
              />
              <span className="font-semibold" style={{ color: plColor(m.bog.pl) }}>{pl(m.bog.pl)}</span>
            </span>
            <span role="cell" className="text-right font-semibold" style={{ color: plColor(sumOrNull(m.sp)) }}>{m.sp.n ? pl(m.sp.pl) : '—'}</span>
          </div>
        ))}
        <div role="row" className={`${grid} gh-num border-t border-gh-edge px-4 py-[13px] font-bold md:px-6`}>
          <span role="rowheader" className="font-sans">All</span>
          <span role="cell" className="text-right">{count(all.bog.n)}</span>
          <span role="cell" className="text-right">{count(all.bog.won)}</span>
          <span role="cell" className="text-right">{count(all.bog.placed)}</span>
          <span role="cell" className="hidden text-right md:block">{stake(all.bog.staked)}</span>
          <span role="cell" className="text-right md:text-left" style={{ color: plColor(all.bog.pl) }}>{pl(all.bog.pl)}</span>
          <span role="cell" className="text-right" style={{ color: plColor(sumOrNull(all.sp)) }}>{all.sp.n ? pl(all.sp.pl) : '—'}</span>
        </div>
      </div>
    </Panel>
  )
}

// The Results tab: the bets added up, split three ways, the two pick times side by side, and month by month.
export default function ResultsTab({ bets, error, start }) {
  if (error) return <p className="text-sm text-gh-red">Couldn't load the bets: {error}.</p>
  if (!bets) return <p className="text-sm text-gh-muted">Loading the results…</p>
  if (!bets.some(isSettled)) {
    return (
      <Panel className="p-[22px]">
        <h2 className="gh-display text-[26px] leading-none font-extrabold">No results yet</h2>
        <p className="mt-1.5 max-w-[65ch] text-[13px] text-gh-muted">
          A bet is settled about half an hour after its race, once Sporting Life’s result and the SP are in. The results build up here from then.
        </p>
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
