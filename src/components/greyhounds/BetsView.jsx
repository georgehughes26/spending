import { useMemo } from 'react'
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { FadeInItem } from '../motion'
import { Note, TooltipBox } from '../health/parts'
import { axisTick, niceTicks } from '../health/chartTheme'
import { weekday } from '../../lib/health/dates'
import {
  BET_RULE,
  BSP_COMMISSION,
  betOutcome,
  betResults,
  count,
  dayBets,
  dayLabel,
  percent,
  price,
  raceTime,
  ruleText,
  shortDay,
  stakeText,
  units,
  unitSize,
  unitsText,
} from '../../lib/greyhounds'
import { DASH, TINT, ghTheme } from './ghTheme'
import { DayPicker, Dog, Figure, TrialBadge } from './parts'
import { LineKey } from './ProfitCharts'

const HERO =
  '!border-neon-green/40 bg-gradient-to-br from-neon-green/25 to-neon-green/5 !shadow-[0_16px_40px_-12px_rgba(0,230,118,0.25)]'
const betCount = (n) => `${count(n)} bet${n === 1 ? '' : 's'}`
const dayShort = (d) => `${weekday(d)} ${shortDay(d)}`

// The rule, under the Live/Replay switch.
export function BetsIntro({ kind, today, liveStart }) {
  const line = `${BET_RULE.minChance}%`
  return (
    <p className="text-sm text-zinc-400">
      <TrialBadge className="mr-1.5 align-[1px]" />
      A bet is any model pick with a win chance of {line} or more, {stakeText()} each, at Betfair SP and at the bookmakers' SP.{' '}
      {kind === 'live'
        ? `Paper bets only. Counting ${today >= liveStart ? 'started' : 'starts'} on ${shortDay(liveStart)}. The ${line} line was chosen after looking at the replays, so it isn't proven until live races back it up.`
        : `Here it runs on the replays, kept apart from the live totals. The ${line} line was chosen after looking at these replays, so they flatter it.`}
    </p>
  )
}

// ---- one day's bets

function Badge({ o }) {
  return (
    <span className={`inline-flex h-7 shrink-0 items-center justify-center rounded-md border px-2 text-xs font-semibold whitespace-nowrap ${TINT[o.tone]}`}>
      {o.label}
    </span>
  )
}

// A bet's result at each price: units won or lost, and the price it was at where that's known.
// Bookmaker SP is only stored for the winner, so a losing bet shows just its -1.
function atBsp(bet, o) {
  if (o.tone === 'none') return null
  if (o.bsp == null) return { value: null, note: 'None', missing: 'No Betfair SP' }
  return { value: units(o.bsp), note: bet.model_bsp ? `at ${price(bet.model_bsp)}` : null }
}
function atSp(bet, o) {
  if (o.tone === 'none') return null
  if (o.sp == null) return { value: null, note: 'To come', missing: 'Bookmaker SP to come' }
  return { value: units(o.sp), note: o.tone === 'won' && bet.winner_sp ? `at ${bet.winner_sp}` : null }
}

function PriceCell({ r }) {
  if (!r) return <span className="text-zinc-500">—</span>
  return (
    <span className="tabular-nums">
      {r.value && <span className="block font-semibold text-zinc-100">{r.value}</span>}
      {r.note && <span className="block text-xs text-zinc-400">{r.note}</span>}
    </span>
  )
}

const racePart = (bet) => [bet.grade, bet.distance && `${bet.distance}m`].filter(Boolean).join(' · ')

// Phones and tablets: one block per bet.
function BetItem({ bet, now }) {
  const o = betOutcome(bet, now)
  const prices = [
    ['Betfair SP', atBsp(bet, o)],
    ['Bookmaker SP', atSp(bet, o)],
  ].filter(([, r]) => r)
  return (
    <li className="flex gap-3 py-3">
      <span className="w-11 shrink-0 pt-0.5 text-sm font-semibold text-zinc-100 tabular-nums">{raceTime(bet)}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 pt-0.5 text-sm">
            <span className="font-medium text-zinc-100">{bet.track}</span> <span className="text-zinc-400">{racePart(bet)}</span>
          </span>
          <Badge o={o} />
        </div>
        <div className="mt-1.5 flex min-w-0 items-center gap-2 text-sm">
          <Dog trap={bet.model_trap} name={bet.model_pick} />
          <span className="shrink-0 text-zinc-400 tabular-nums">{bet.win_chance}%</span>
        </div>
        {prices.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-zinc-400">
            {prices.map(([label, r]) => (
              <span key={label} className="tabular-nums">
                {r.value ? (
                  <>
                    {label} <span className="font-semibold text-zinc-100">{r.value}</span>
                    {r.note && ` ${r.note}`}
                  </>
                ) : (
                  r.missing
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </li>
  )
}

// Wide screens: a table.
function BetTable({ list, now }) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <thead>
        <tr className="text-xs text-zinc-400">
          <th scope="col" className="w-14 pb-2 font-medium">Time</th>
          <th scope="col" className="w-40 pb-2 font-medium">Race</th>
          <th scope="col" className="pb-2 font-medium">Bet</th>
          <th scope="col" className="w-24 pb-2 font-medium">Win chance</th>
          <th scope="col" className="w-24 pb-2 font-medium">Result</th>
          <th scope="col" className="w-32 pb-2 text-right font-medium">Betfair SP, units</th>
          <th scope="col" className="w-36 pb-2 text-right font-medium">Bookmaker SP, units</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-white/10">
        {list.map((bet) => {
          const o = betOutcome(bet, now)
          return (
            <tr key={bet.race_id} className="align-top">
              <td className="py-2.5 font-semibold text-zinc-100 tabular-nums">{raceTime(bet)}</td>
              <td className="py-2.5 pr-2">
                <span className="block truncate font-medium text-zinc-100">{bet.track}</span>
                <span className="block text-xs text-zinc-400">{racePart(bet)}</span>
              </td>
              <td className="py-2.5 pr-3"><span className="flex min-w-0"><Dog trap={bet.model_trap} name={bet.model_pick} /></span></td>
              <td className="py-2.5 text-zinc-300 tabular-nums">{bet.win_chance}%</td>
              <td className="py-2.5"><Badge o={o} /></td>
              <td className="py-2.5 text-right"><PriceCell r={atBsp(bet, o)} /></td>
              <td className="py-2.5 text-right"><PriceCell r={atSp(bet, o)} /></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function DaySummary({ list, now }) {
  const r = betResults(list)
  const unsettled = list.length - r.n
  const waiting = (label) => list.filter((b) => b.model_won == null && betOutcome(b, now).label === label).length
  const parts = [
    r.wins > 0 && `${count(r.wins)} won`,
    r.n - r.wins > 0 && `${count(r.n - r.wins)} lost`,
    waiting('To run') > 0 && `${count(waiting('To run'))} to run`,
    waiting('Result due') > 0 && `${count(waiting('Result due'))} awaiting a result`,
    waiting('No result') > 0 && `${count(waiting('No result'))} with no result`,
  ].filter(Boolean)
  const money = [r.bsp.n > 0 && `${unitsText(r.bsp.pl)} at Betfair SP`, r.sp.n > 0 && `${unitsText(r.sp.pl)} at bookmaker SP`].filter(Boolean)
  return (
    <p className="mt-1 text-sm text-zinc-400">
      {betCount(list.length)}: {parts.join(', ')}.
      {money.length > 0 && (
        <>
          {' '}
          {unsettled > 0 ? 'So far' : 'On the day'}: <span className="font-medium text-zinc-100">{money.join(', ')}</span>.
        </>
      )}
    </p>
  )
}

function DayBetsCard({ kind, all, error, day: shown, days, onDay, today, test, now }) {
  const list = all ? dayBets(all, shown) : null
  const isToday = kind === 'live' && shown === today
  return (
    <Card title={isToday ? "Today's bets" : 'Bets'} action={days.length > 0 && <DayPicker day={shown} days={days} onDay={onDay} />}>
      {kind === 'live' && !days.includes(today) && <p className="mb-3 text-sm text-zinc-300">Today's picks aren't in yet.</p>}
      {shown && (
        <div className="mb-4">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-300">
            <span className="font-medium text-zinc-100">{dayLabel(shown)}</span>
            {test && (
              <span className="rounded-md border border-neon-yellow/40 bg-neon-yellow/15 px-2 py-0.5 text-xs font-semibold text-neon-yellow">
                Test day, not counted
              </span>
            )}
          </p>
          {list?.length > 0 && <DaySummary list={list} now={now} />}
        </div>
      )}
      {error && <p className="text-sm text-neon-red">Couldn't load the bets: {error}</p>}
      {!all && !error && <p className="text-sm text-zinc-400">Loading the bets…</p>}
      {list && list.length === 0 && (
        <p className="text-sm text-zinc-400">
          No bets {isToday ? 'today' : 'on this day'}: none of the model's picks {isToday ? 'has' : 'had'} a win chance of {BET_RULE.minChance}% or more.
        </p>
      )}
      {list?.length > 0 && (
        <>
          <ul className="divide-y divide-white/10 lg:hidden">
            {list.map((bet) => <BetItem key={bet.race_id} bet={bet} now={now} />)}
          </ul>
          <div className="hidden lg:block"><BetTable list={list} now={now} /></div>
        </>
      )}
    </Card>
  )
}

// ---- results

function dropWhen(drop, list) {
  const to = list[drop.to].day
  const from = drop.from < 0 ? null : list[drop.from].day
  const span = !from ? `from the start to ${shortDay(to)}` : from === to ? `on ${shortDay(to)}` : `${shortDay(from)} to ${shortDay(to)}`
  return `${betCount(drop.bets)}, ${span}`
}

function PriceColumn({ title, r, list, empty }) {
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-medium uppercase tracking-wide text-white/80">{title}</h3>
      {r.n ? (
        <>
          <div className="mt-0.5 font-bold tracking-tight text-white tabular-nums">
            <span className="text-3xl sm:text-4xl">{units(r.pl)}</span> <span className="text-base font-semibold text-white/80">units</span>
          </div>
          <div className="mt-1 text-sm text-white/90">Return {percent(r.roi, true)}</div>
          <div className="text-xs text-white/80">{betCount(r.n)}</div>
          <div className="mt-3 text-xs font-medium uppercase tracking-wide text-white/80">Biggest drop</div>
          <div className="text-lg font-semibold text-white tabular-nums">{r.drop ? unitSize(r.drop.units) : 'None yet'}</div>
          <div className="text-xs text-white/80">{r.drop ? dropWhen(r.drop, list) : 'It has only gone up so far.'}</div>
        </>
      ) : (
        <p className="mt-1 text-sm text-white/80">{empty}</p>
      )}
    </div>
  )
}

function ResultsCard({ results, kind, label, bspTo }) {
  const { n, wins, strike, bsp, sp, both, bets: list } = results
  const replay = kind === 'replay'
  const notes = [
    `Betfair SP takes ${BSP_COMMISSION}% commission off winnings.`,
    bsp.n < n &&
      (replay
        ? `Betfair SP covers ${count(bsp.n)} of the ${betCount(n)}: replays only have one where Betfair's historic data has the race${bspTo ? `, and it runs to ${shortDay(bspTo)}` : ''}.`
        : `${betCount(n - bsp.n)} had no Betfair SP.`),
    sp.n < n && !replay && `${betCount(n - sp.n)} ${n - sp.n === 1 ? 'is' : 'are'} waiting for the official result, which brings the bookmakers' SP the morning after.`,
    both.n > 0 &&
      (both.n < bsp.n || both.n < sp.n) &&
      `Like for like, on the ${betCount(both.n)} with both prices: ${unitsText(both.bsp)} at Betfair SP, ${unitsText(both.sp)} at bookmaker SP.`,
  ].filter(Boolean)
  return (
    <Card title="Results" action={<TrialBadge />} className={HERO} titleClassName="!text-neon-green">
      <p className="text-sm text-white/90">
        {ruleText()} · <span className="whitespace-nowrap">{label}</span>
      </p>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="col-span-2 lg:col-span-1">
          <Figure label="Strike rate" value={percent(strike)} note={`${count(wins)} won of the ${betCount(n)} settled`} large />
        </div>
        <PriceColumn
          title="At Betfair SP"
          r={bsp}
          list={list}
          empty={replay ? "None of these bets has a Betfair SP: Betfair's historic data doesn't reach them." : 'No Betfair SPs yet.'}
        />
        <PriceColumn title="At bookmaker SP" r={sp} list={list} empty="No official results yet. They come the morning after each race." />
      </div>
      <ul className="mt-4 flex flex-col gap-1 text-xs text-white/80">
        {notes.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </Card>
  )
}

// ---- running P/L, bet by bet

function BetTip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  if (!p.bet) return <TooltipBox title="Start" lines={['0 units at each price']} />
  const b = p.bet
  const o = betOutcome(b)
  const both = (bsp, sp) => [bsp != null && `${units(bsp)} at Betfair SP`, sp != null && `${units(sp)} at bookmaker SP`].filter(Boolean).join(', ')
  return (
    <TooltipBox
      title={`Bet ${count(p.i)} · ${dayShort(b.day)}`}
      lines={[
        `${raceTime(b)} ${b.track}: trap ${b.model_trap} ${b.model_pick ?? ''} (${b.win_chance}%)`,
        `${o.label}: ${both(o.bsp, o.sp)}`,
        `Running total: ${both(p.bsp, p.sp)}`,
      ]}
    />
  )
}

function RunningCard({ results, kind }) {
  const t = ghTheme
  const { points, bsp, sp, bets: list } = results
  const lines = [
    bsp.n > 0 && { key: 'bsp', label: 'Betfair SP', color: t.model, dash: DASH.model, width: 2.5, end: bsp.pl },
    sp.n > 0 && { key: 'sp', label: 'Bookmaker SP', color: t.fav, dash: DASH.fav, width: 2, end: sp.pl },
  ].filter(Boolean)
  // the biggest drop is shaded for the first price shown
  const shade = bsp.n ? bsp.drop && { ...bsp.drop, at: 'Betfair SP' } : sp.drop && { ...sp.drop, at: 'bookmaker SP' }
  const values = points.flatMap((p) => [p.bsp, p.sp]).filter((v) => v != null)
  const ticks = niceTicks(Math.min(0, ...values), Math.max(1, ...values))
  // a date under the first bet of each day; the axis leaves out any that would overlap
  const dayStarts = list.flatMap((b, k) => (k === 0 || b.day !== list[k - 1].day ? [k + 1] : []))
  const stops =
    bsp.n && sp.n && bsp.last !== sp.last
      ? bsp.last < sp.last
        ? `The Betfair SP line stops on ${shortDay(bsp.last)}${kind === 'replay' ? ", where Betfair's historic data ends" : ''}.`
        : `The bookmaker SP line stops at the last official result, on ${shortDay(sp.last)}.`
      : ''
  return (
    <Card title="Running P/L">
      <Note>
        {stakeText()} on each bet, added up bet by bet in race order.
        {shade && ` Shaded: the biggest drop at ${shade.at}, ${unitSize(shade.units)} over ${betCount(shade.bets)}.`} {stops}
      </Note>
      <div className="h-64 w-full sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis
              type="number"
              dataKey="i"
              domain={[0, points.length - 1]}
              ticks={dayStarts}
              tickFormatter={(i) => (i > 0 ? shortDay(list[i - 1]?.day) : 'Start')}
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
            {shade && <ReferenceArea x1={shade.from + 1} x2={shade.to + 1} fill={t.lost} fillOpacity={0.16} stroke="none" />}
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
      <LineKey items={lines} format={unitsText}>
        {shade && (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-4 rounded-[3px]" style={{ background: t.lost, opacity: 0.4 }} />
            Biggest drop at {shade.at}
          </li>
        )}
      </LineKey>
    </Card>
  )
}

// The Bets view: the day's bets first, then how the rule has done in the period.
// all is every bet of this kind (null while loading); periodDays are the days the period covers.
export default function BetsView({ kind, all, error, day: shown, days, onDay, today, test, now, liveStart, periodDays, label, bspTo }) {
  const results = useMemo(() => (all ? betResults(all.filter((b) => !b.test && periodDays.has(b.day))) : null), [all, periodDays])
  const empty =
    kind === 'live' && today < liveStart
      ? `No counted bets yet. Counting starts on ${shortDay(liveStart)}.`
      : kind === 'live'
        ? 'No settled bets in this period yet. Results show here as races finish.'
        : 'No settled bets in this period.'
  return (
    <>
      {days.length > 0 && (
        <FadeInItem>
          <DayBetsCard kind={kind} all={all} error={error} day={shown} days={days} onDay={onDay} today={today} test={test} now={now} />
        </FadeInItem>
      )}
      {results && results.n > 0 && (
        <>
          <FadeInItem><ResultsCard results={results} kind={kind} label={label} bspTo={bspTo} /></FadeInItem>
          <FadeInItem><RunningCard results={results} kind={kind} /></FadeInItem>
        </>
      )}
      {results && results.n === 0 && (
        <FadeInItem>
          <Card title="Results" action={<TrialBadge />}>
            <p className="text-sm text-zinc-400">{empty}</p>
          </Card>
        </FadeInItem>
      )}
    </>
  )
}
