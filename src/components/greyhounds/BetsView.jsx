import { useMemo, useState } from 'react'
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { FadeInItem } from '../motion'
import { Note, TooltipBox } from '../health/parts'
import { axisTick, niceTicks } from '../health/chartTheme'
import { weekday } from '../../lib/health/dates'
import {
  BET_RULE,
  BSP_COMMISSION,
  PRICES,
  betDays,
  betStatus,
  bogApplies,
  count,
  dayBets,
  dayLabel,
  isSettled,
  odds,
  priceTotals,
  raceTime,
  runningProfit,
  shortDay,
  signed,
  stakeText,
  units,
  unitsText,
} from '../../lib/greyhounds'
import { formatGBP } from '../../utils/format'
import { DASH, TINT, ghTheme } from './ghTheme'
import { DayPicker, Dog } from './parts'
import { LineKey } from './ProfitCharts'

const betCount = (n) => `${count(n)} bet${n === 1 ? '' : 's'}`
const dayShort = (d) => `${weekday(d)} ${shortDay(d)}`
const monthName = (m) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))

// Each price's line on the chart: also told apart by pattern, not colour alone.
const LINES = {
  b365: { color: ghTheme.model, dash: DASH.model, width: 2.5 },
  bf_sp: { color: ghTheme.rp, dash: DASH.fav, width: 2 },
  bookie: { color: ghTheme.fav, dash: DASH.rp, width: 2 },
}

// ---- £ a unit: a display choice on this device only

const UNIT_KEY = 'greyhounds_unit_gbp'
const UNIT_DEFAULT = 10

function useUnitSize() {
  const [size, setSize] = useState(() => {
    try {
      const v = Number(localStorage.getItem(UNIT_KEY))
      return v > 0 ? v : UNIT_DEFAULT
    } catch {
      return UNIT_DEFAULT
    }
  })
  const choose = (v) => {
    setSize(v)
    try {
      localStorage.setItem(UNIT_KEY, String(v))
    } catch {
      // private browsing: the choice just isn't remembered
    }
  }
  return [size, choose]
}

const unitPounds = (size) => formatGBP(size, { pence: size % 1 !== 0 })
const asPounds = (unitsValue, size) => signed(Math.round(unitsValue * size * 100) / 100)

function UnitSize({ size, onSize }) {
  const [text, setText] = useState(String(size))
  return (
    <label className="flex items-center gap-2 text-sm text-zinc-400">
      £ a unit
      <input
        type="number"
        inputMode="decimal"
        min="0.5"
        step="0.5"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const v = Number(e.target.value)
          if (v > 0) onSize(v)
        }}
        className="min-h-9 w-20 rounded-lg border border-white/15 bg-white/5 px-2 text-sm text-zinc-100 tabular-nums outline-none focus:border-neon-green"
      />
    </label>
  )
}

// The rule, under the view switch.
export function BetsIntro({ liveStart }) {
  return (
    <p className="text-sm text-zinc-400">
      The model's top pick is a bet when its win chance is {BET_RULE.one} or more (1 unit), or {BET_RULE.two} or more (2 units). Chance
      is rounded down, so 49.9 shows as 49 on a 1-unit bet. Races where fewer than half the dogs have form are never bets. Picks use form only, before any price is seen. Paper bets only, counted
      from {shortDay(liveStart)}.
    </p>
  )
}

// ---- the three totals

const TILE_NOTE = {
  b365: (n) => `${betCount(n)} settled with a bet365 price. A winner pays the bigger of that price and the bookmaker SP.`,
  bf_sp: (n) => `${betCount(n)} settled, after ${BSP_COMMISSION}% commission on winnings.`,
  bookie: (n) => `${betCount(n)} settled. A winner counts at bet365's SP on the day, then GBGB's official SP the morning after.`,
}

function PriceTiles({ totals, unitSize }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {PRICES.map((p) => {
        const t = totals[p.key]
        return (
          <Card key={p.key} title={p.title} className="!p-4">
            {t.n ? (
              <>
                <div className="font-bold tracking-tight text-zinc-100 tabular-nums">
                  <span className="text-3xl">{units(t.pl)}</span> <span className="text-base font-semibold text-zinc-400">units</span>
                </div>
                <div className="mt-0.5 text-sm text-zinc-300 tabular-nums">
                  {asPounds(t.pl, unitSize)} at {unitPounds(unitSize)} a unit
                </div>
                <p className="mt-2 text-xs text-zinc-400">{TILE_NOTE[p.key](t.n)}</p>
              </>
            ) : (
              <p className="text-sm text-zinc-400">No settled bets with this price yet.</p>
            )}
          </Card>
        )
      })}
    </div>
  )
}

// ---- one day's bets

function StatusBadge({ s }) {
  return (
    <span className={`inline-flex h-7 shrink-0 items-center justify-center rounded-md border px-2 text-xs font-semibold whitespace-nowrap ${TINT[s.tone]}`}>
      {s.label}
    </span>
  )
}

// The first bet365 price and when it was seen. When the bookmaker SP came back bigger, that is what
// bet365 pays (Best Odds Guaranteed), so it shows instead, with a BOG tag and the first price on hover.
function Bet365({ bet, wide }) {
  if (bet.b365 == null) return <span className="text-zinc-500">—</span>
  const first = bet.b365_frac || odds(bet.b365)
  if (bogApplies(bet)) {
    const why = `First bet365 price ${first}${bet.b365_at ? ` at ${bet.b365_at}` : ''}. The bookmaker SP was bigger, so bet365 pays that.`
    return (
      <span title={why} className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">
        <span className="font-medium text-zinc-100">{bet.bookie_sp_text || odds(bet.bookie_sp)}</span>
        <span className="rounded-[4px] bg-neon-green px-1 text-[10px] font-bold leading-4 text-zinc-950">BOG</span>
        {!wide && <span className="text-xs text-zinc-400">(first price {first})</span>}
        <span className="sr-only">{why}</span>
      </span>
    )
  }
  return (
    <span className="tabular-nums">
      <span className="font-medium text-zinc-100">{first}</span>
      {bet.b365_at && <span className="ml-1 text-xs text-zinc-400">{bet.b365_at}</span>}
    </span>
  )
}

function BetfairSp({ bet }) {
  if (bet.bf_sp == null) return <span className="text-zinc-500">—</span>
  return bet.bf_sp_kind === 'projected' ? (
    <span className="text-zinc-400 tabular-nums">
      {odds(bet.bf_sp)} <span className="text-xs">projected</span>
    </span>
  ) : (
    <span className="font-medium text-zinc-100 tabular-nums">{odds(bet.bf_sp)}</span>
  )
}

function BookieSp({ bet }) {
  if (bet.bookie_sp_text) return <span className="font-medium text-zinc-100 tabular-nums">{bet.bookie_sp_text}</span>
  if (bet.status === 'lost') return <span className="text-xs text-zinc-400">not needed</span>
  return <span className="text-zinc-500">—</span>
}

function Units({ v }) {
  if (v == null) return <span className="text-zinc-500">—</span>
  const n = Number(v)
  return <span className={`font-semibold tabular-nums ${n > 0 ? 'text-neon-green' : n < 0 ? 'text-neon-red' : 'text-zinc-100'}`}>{units(n)}</span>
}

const racePart = (bet) => [bet.grade, bet.distance && `${bet.distance}m`].filter(Boolean).join(' · ')

// Phones and tablets: one block per bet.
function BetItem({ bet, now }) {
  const s = betStatus(bet, now)
  const settled = isSettled(bet)
  return (
    <li className="flex gap-3 py-3">
      <span className="w-11 shrink-0 pt-0.5 text-sm font-semibold text-zinc-100 tabular-nums">{raceTime(bet)}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 pt-0.5 text-sm">
            <span className="font-medium text-zinc-100">{bet.track}</span> <span className="text-zinc-400">{racePart(bet)}</span>
          </span>
          <StatusBadge s={s} />
        </div>
        <div className="mt-1.5 flex min-w-0 items-center gap-2 text-sm">
          <Dog trap={bet.trap} name={bet.dog} />
          <span className="shrink-0 text-zinc-400 tabular-nums">chance {bet.chance}</span>
          <span className={`shrink-0 tabular-nums ${bet.stake > 1 ? 'font-semibold text-zinc-100' : 'text-zinc-400'}`}>{stakeText(bet.stake)}</span>
        </div>
        {bet.status === 'lost' && bet.winner && <p className="mt-1 text-xs text-zinc-400">Winner: {bet.winner}</p>}
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-zinc-400">
          <dt>bet365</dt>
          <dd><Bet365 bet={bet} /></dd>
          <dt>Betfair SP</dt>
          <dd><BetfairSp bet={bet} /></dd>
          <dt>Bookmaker SP</dt>
          <dd><BookieSp bet={bet} /></dd>
          {settled && (
            <>
              <dt>Units</dt>
              <dd className="flex flex-wrap gap-x-3">
                <span>bet365 <Units v={bet.pl_b365} /></span>
                <span>Betfair SP <Units v={bet.pl_bf_sp} /></span>
              </dd>
            </>
          )}
        </dl>
      </div>
    </li>
  )
}

// Wide screens: a table, as the dashboard had it.
function BetTable({ list, now }) {
  const th = 'pb-2 pr-3 font-medium whitespace-nowrap'
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[60rem] text-left text-sm">
        <thead>
          <tr className="text-xs text-zinc-400">
            <th scope="col" className={th}>Time</th>
            <th scope="col" className={th}>Track</th>
            <th scope="col" className={th}>Bet</th>
            <th scope="col" className={`${th} text-right`}>Chance</th>
            <th scope="col" className={`${th} text-right`}>Units</th>
            <th scope="col" className={th}>bet365</th>
            <th scope="col" className={th}>Betfair SP</th>
            <th scope="col" className={th}>Bookmaker SP</th>
            <th scope="col" className={th}>Result</th>
            <th scope="col" className={`${th} text-right`}>Units at bet365</th>
            <th scope="col" className="pb-2 text-right font-medium whitespace-nowrap">Units at Betfair SP</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10">
          {list.map((bet) => {
            const s = betStatus(bet, now)
            return (
              <tr key={bet.race_id} className="align-top">
                <td className="py-2.5 pr-3 font-semibold text-zinc-100 tabular-nums">{raceTime(bet)}</td>
                <td className="py-2.5 pr-3">
                  <span className="block whitespace-nowrap font-medium text-zinc-100">{bet.track}</span>
                  <span className="block text-xs whitespace-nowrap text-zinc-400">{racePart(bet)}</span>
                </td>
                <td className="max-w-48 py-2.5 pr-3"><span className="flex min-w-0"><Dog trap={bet.trap} name={bet.dog} /></span></td>
                <td className="py-2.5 pr-3 text-right text-zinc-300 tabular-nums">{bet.chance}</td>
                <td className={`py-2.5 pr-3 text-right tabular-nums ${bet.stake > 1 ? 'font-semibold text-zinc-100' : 'text-zinc-300'}`}>{bet.stake}</td>
                <td className="py-2.5 pr-3 whitespace-nowrap"><Bet365 bet={bet} wide /></td>
                <td className="py-2.5 pr-3 whitespace-nowrap"><BetfairSp bet={bet} /></td>
                <td className="py-2.5 pr-3 whitespace-nowrap"><BookieSp bet={bet} /></td>
                <td className="py-2.5 pr-3">
                  <StatusBadge s={s} />
                  {bet.status === 'lost' && bet.winner && <span className="mt-0.5 block text-xs whitespace-nowrap text-zinc-400">{bet.winner}</span>}
                </td>
                <td className="py-2.5 pr-3 text-right"><Units v={bet.pl_b365} /></td>
                <td className="py-2.5 text-right"><Units v={bet.pl_bf_sp} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// "Thu 10 Dec: 8 bets for 10 units, 3 still to run. So far: +2.30 units at bet365, ..."
function DaySummary({ list, now }) {
  const staked = list.reduce((t, b) => t + Number(b.stake), 0)
  const toRun = list.filter((b) => betStatus(b, now).label === 'To run').length
  const due = list.filter((b) => betStatus(b, now).label === 'Result due').length
  const won = list.filter((b) => b.status === 'won').length
  const t = priceTotals(list)
  const money = PRICES.filter((p) => t[p.key].n).map((p) => `${unitsText(t[p.key].pl)} at ${p.prose}`)
  const left = [toRun && `${count(toRun)} still to run`, due && `${count(due)} waiting for a result`].filter(Boolean)
  return (
    <p className="mt-1 text-sm text-zinc-400">
      {betCount(list.length)} for {stakeText(staked)}
      {won > 0 && `, ${count(won)} won`}
      {left.length ? `, ${left.join(', ')}.` : '. All run.'}
      {money.length > 0 && (
        <>
          {' '}
          {left.length ? 'So far' : 'On the day'}: <span className="font-medium text-zinc-100">{money.join(', ')}</span>.
        </>
      )}
    </p>
  )
}

function DayBetsCard({ bets, day, days, onDay, today, now }) {
  const list = dayBets(bets, day)
  const isToday = day === today
  return (
    <Card title={isToday ? "Today's bets" : 'Bets by day'} action={days.length > 0 && <DayPicker day={day} days={days} onDay={onDay} />}>
      {!days.includes(today) && <p className="mb-3 text-sm text-zinc-300">No bets for today yet: the picks come from about 9am.</p>}
      <div className="mb-4">
        <p className="text-sm font-medium text-zinc-100">{dayLabel(day)}</p>
        {list.length > 0 && <DaySummary list={list} now={now} />}
      </div>
      {list.length > 0 && (
        <>
          <ul className="divide-y divide-white/10 lg:hidden">
            {list.map((bet) => <BetItem key={bet.race_id} bet={bet} now={now} />)}
          </ul>
          <div className="hidden lg:block"><BetTable list={list} now={now} /></div>
        </>
      )}
      <p className="mt-4 text-xs text-zinc-400">
        bet365 is the first bet365 price seen for the bet, and when. If the bookmaker SP comes back bigger, that is what bet365 pays (Best
        Odds Guaranteed), so it shows instead, tagged BOG. Betfair SP is Betfair's projected SP from just before the off until an actual one
        is known. Units are the profit or loss for the bet's stake.
      </p>
    </Card>
  )
}

// ---- running profit, bet by bet

function BetTip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  if (!p.bet) return <TooltipBox title="Start" lines={['0 units at each price']} />
  const b = p.bet
  return (
    <TooltipBox
      title={`Bet ${count(p.i)} · ${dayShort(b.day)} ${raceTime(b)}`}
      lines={[
        `${b.track}: trap ${b.trap} ${b.dog ?? ''}, ${stakeText(b.stake)}, ${b.status === 'won' ? 'won' : 'lost'}`,
        ...PRICES.filter((x) => p[x.key] != null).map((x) => `${x.label}: ${unitsText(p[x.key])} so far`),
      ]}
    />
  )
}

function RunningCard({ bets }) {
  const t = ghTheme
  const { points, settled, has } = useMemo(() => runningProfit(bets), [bets])
  const lines = PRICES.filter((p) => has[p.key]).map((p) => {
    const last = [...points].reverse().find((x) => x[p.key] != null)
    return { key: p.key, label: p.label, ...LINES[p.key], end: last?.[p.key] ?? 0 }
  })
  const values = points.flatMap((x) => PRICES.map((p) => x[p.key])).filter((v) => v != null)
  const ticks = niceTicks(Math.min(0, ...values), Math.max(1, ...values))
  // a date under the first bet of each day; the axis leaves out any that would overlap
  const dayStarts = settled.flatMap((b, k) => (k === 0 || b.day !== settled[k - 1].day ? [k + 1] : []))
  return (
    <Card title="Running profit">
      <Note>Units, each settled bet in race order, at each price. The bet365 line only counts bets that had a bet365 price.</Note>
      <div className="h-64 w-full sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis
              type="number"
              dataKey="i"
              domain={[0, Math.max(1, points.length - 1)]}
              ticks={dayStarts}
              tickFormatter={(i) => (i > 0 ? shortDay(settled[i - 1]?.day) : 'Start')}
              interval="preserveStartEnd"
              minTickGap={24}
              allowDecimals={false}
              tick={axisTick(t)}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              domain={[ticks[0], ticks.at(-1)]}
              ticks={ticks}
              interval={0}
              tickFormatter={(v) => v.toLocaleString('en-GB')}
              tick={axisTick(t)}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <Tooltip content={<BetTip />} cursor={{ stroke: t.muted }} />
            <ReferenceLine y={0} stroke={t.axis} />
            {lines.map((l) => (
              <Line
                key={l.key}
                dataKey={l.key}
                type="linear"
                stroke={l.color}
                strokeWidth={l.width}
                strokeDasharray={l.dash}
                dot={false}
                activeDot={{ r: 5, fill: l.color, stroke: t.surface, strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <LineKey items={lines} format={unitsText} />
    </Card>
  )
}

// ---- day by day

function DaysCard({ bets }) {
  const rows = useMemo(() => betDays(bets), [bets])
  const th = 'px-2 py-2 font-medium whitespace-nowrap'
  return (
    <Card title="Day by day">
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm tabular-nums">
          <caption className="sr-only">Each day's bets, and the units won or lost at each price</caption>
          <thead className="text-xs text-zinc-400">
            <tr className="border-b border-white/10">
              <th scope="col" className={th}>Day</th>
              <th scope="col" className={`${th} text-right`}>Bets</th>
              <th scope="col" className={`${th} text-right`}>Won</th>
              <th scope="col" className={`${th} text-right`}>Units staked</th>
              {PRICES.map((p) => <th key={p.key} scope="col" className={`${th} text-right`}>{p.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.map((r) => (
              <tr key={r.day}>
                <th scope="row" className="px-2 py-2 font-normal whitespace-nowrap text-zinc-300">{dayShort(r.day)}</th>
                <td className="px-2 py-2 text-right text-zinc-300">{count(r.bets)}</td>
                <td className="px-2 py-2 text-right text-zinc-300">{count(r.won)}</td>
                <td className="px-2 py-2 text-right text-zinc-300">{count(r.staked)}</td>
                {PRICES.map((p) => <td key={p.key} className="px-2 py-2 text-right"><Units v={r[p.key]} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

// ---- the 2026 walk-forward test that came with the model (gh_model.info.bet_test)

function TestCard({ test }) {
  const th = 'px-2 py-2 font-medium whitespace-nowrap'
  const cell = 'px-2 py-2 text-right text-zinc-300'
  return (
    <Card title="How the rule did before going live">
      <Note>
        {shortDay(test.from)} to {shortDay(test.to)} 2026. Each month was picked by a version of the model trained only on races before it
        (from January 2025), so it never saw the races it picked. December only counts races up to {shortDay(test.bf_sp_to)}, where
        Betfair's historic files end. Units at Betfair SP after {BSP_COMMISSION}% commission, and at bookmaker SP.
      </Note>
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm tabular-nums">
          <caption className="sr-only">Each month of the 2026 test, in units</caption>
          <thead className="text-xs text-zinc-400">
            <tr className="border-b border-white/10">
              <th scope="col" className={th}>Month</th>
              <th scope="col" className={`${th} text-right`}>Bets</th>
              <th scope="col" className={`${th} text-right`}>Won</th>
              <th scope="col" className={`${th} text-right`}>Units staked</th>
              <th scope="col" className={`${th} text-right`}>Betfair SP</th>
              <th scope="col" className={`${th} text-right`}>Bookmaker SP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {test.months.map((m) => (
              <tr key={m.month}>
                <th scope="row" className="px-2 py-2 font-normal whitespace-nowrap text-zinc-300">
                  {monthName(m.month)}
                  {m.month === test.bf_sp_to?.slice(0, 7) && ` (to ${shortDay(test.bf_sp_to)})`}
                </th>
                <td className={cell}>{m.bets != null ? count(m.bets) : '—'}</td>
                <td className={cell}>{m.won != null ? count(m.won) : '—'}</td>
                <td className={cell}>{m.staked != null ? count(m.staked) : '—'}</td>
                <td className="px-2 py-2 text-right"><Units v={m.bf_sp} /></td>
                <td className="px-2 py-2 text-right"><Units v={m.bookie_sp} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-white/15 font-semibold">
              <th scope="row" className="px-2 py-2 text-left text-zinc-100">All</th>
              <td className="px-2 py-2 text-right text-zinc-100">{count(test.bets)}</td>
              <td className="px-2 py-2 text-right text-zinc-100">{count(test.won)}</td>
              <td className="px-2 py-2 text-right text-zinc-100">{count(test.staked)}</td>
              <td className="px-2 py-2 text-right"><Units v={test.bf_sp} /></td>
              <td className="px-2 py-2 text-right"><Units v={test.bookie_sp} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  )
}

function AboutCard() {
  return (
    <Card title="About the prices">
      <ul className="flex flex-col gap-2 text-sm text-zinc-300">
        <li>
          <span className="font-medium text-zinc-100">bet365</span> prices come from MoviOdds, checked from 9:01am every 15 minutes until
          every bet has one. Only the first price is kept, and it shows here as soon as it's seen. A winner is paid at the bigger of that price and the bookmaker SP (Best Odds
          Guaranteed), with no commission.
        </li>
        <li>
          <span className="font-medium text-zinc-100">Betfair SP</span> is Betfair's projected SP, checked every 5 minutes and kept from
          the last check before the off. If Betfair ever gives the actual SP, that replaces it. {BSP_COMMISSION}% commission comes off
          winnings.
        </li>
        <li>
          <span className="font-medium text-zinc-100">Bookmaker SP</span> is bet365's SP from its result on the day, until GBGB's
          official SP replaces it the morning after. A losing bet costs its stake at any price. A dead heat splits the stake.
        </li>
        <li>
          Results on the day come from bet365 through MoviOdds, or from Betfair when bet365 hasn't one yet. Both show as provisional
          until GBGB confirms them the next morning.
        </li>
      </ul>
    </Card>
  )
}

// The Bets view: today's bets with their prices, the totals at each price, then how they got there.
// bets is every live bet (null while loading).
export default function BetsView({ bets, error, today, now, liveStart, test }) {
  const [unitSize, setUnitSize] = useUnitSize()
  const [picked, setPicked] = useState(null)
  const days = useMemo(() => (bets ? [...new Set(bets.map((b) => b.day))].sort().reverse() : []), [bets])
  const day = picked && days.includes(picked) ? picked : days.includes(today) ? today : days[0]
  const totals = useMemo(() => priceTotals(bets ?? []), [bets])
  const anySettled = (bets ?? []).some(isSettled)

  return (
    <>
      <FadeInItem className="flex justify-end">
        <UnitSize size={unitSize} onSize={setUnitSize} />
      </FadeInItem>
      {error && (
        <FadeInItem>
          <p className="text-sm text-neon-red">
            Couldn't load the bets: {error}. If this says gh_bets is missing, run supabase/migration_greyhounds.sql in the Supabase SQL
            Editor.
          </p>
        </FadeInItem>
      )}
      {!bets && !error && <FadeInItem><p className="text-sm text-zinc-400">Loading the bets…</p></FadeInItem>}
      {bets && (
        <>
          <FadeInItem><PriceTiles totals={totals} unitSize={unitSize} /></FadeInItem>
          {days.length > 0 ? (
            <FadeInItem><DayBetsCard bets={bets} day={day} days={days} onDay={setPicked} today={today} now={now} /></FadeInItem>
          ) : (
            <FadeInItem>
              <Card title="Bets">
                <p className="text-sm text-zinc-400">
                  No bets yet. Counting {today >= liveStart ? 'started' : 'starts'} on {shortDay(liveStart)}: the picks come from about 9am.
                </p>
              </Card>
            </FadeInItem>
          )}
          {anySettled && <FadeInItem><RunningCard bets={bets} /></FadeInItem>}
          {days.length > 0 && <FadeInItem><DaysCard bets={bets} /></FadeInItem>}
        </>
      )}
      {test?.months?.length > 0 && <FadeInItem><TestCard test={test} /></FadeInItem>}
      <FadeInItem><AboutCard /></FadeInItem>
    </>
  )
}
