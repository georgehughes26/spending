import { useEffect, useMemo, useState } from 'react'
import {
  PICK_TIMES,
  PRICES,
  betStatus,
  byOff,
  count,
  dayName,
  exchange,
  finishText,
  isDone,
  isSettled,
  isVoid,
  labelShort,
  offTime,
  odds,
  pairKey,
  pickLabel,
  priceLine,
  raceTypeName,
  runningProfit,
  shortDay,
  spread,
  stakedAt,
  termsText,
  totals,
  ukClock,
} from '../../lib/horses'
import { C, CardLabel, Chip, ColumnHeads, Panel, PillButton, Segmented, StatusPill, Tile, plColor, useMoney } from '../greyhounds/ui'
import { Cloth, ConfidenceBar, EwPill, LineChart, Sparkline } from './ui'

// 'Handicap hurdle 2m5f', 'Chase 3m', 'NH flat 2m'
function raceKind(bet) {
  const type = raceTypeName(bet.race_type)
  return [bet.handicap ? `Handicap ${type.toLowerCase()}` : type, bet.race?.distance].filter(Boolean).join(' ')
}
const raceLine = (bet) => [bet.course, raceKind(bet), termsText(bet.places, bet.ew_frac)].filter(Boolean).join(' · ')
const takenPrice = (bet) => odds(bet.b365_price, bet.b365_frac)
const spText = (bet, extra) => extra?.result?.sp_frac || (bet.sp != null ? odds(bet.sp) : extra?.result?.sp != null ? odds(extra.result.sp) : null)

function useTick(ms) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

// ---- the headline: one big number, its price, and how it got there

// On a phone the labels shorten to 'All', '09:30', '11:00', so the switch stays on one line.
const PERIODS = PICK_TIMES.map((t) => ({ value: t.value, label: <>{t.label}<span className="max-sm:hidden"> picks</span></> }))

function Headline({ bets, start, period, setPeriod, measure, setMeasure }) {
  const { pl, stake } = useMoney()
  const m = PRICES.find((p) => p.key === measure) ?? PRICES[0]
  const ghostKey = m.key === 'bog' ? 'sp' : 'bog'
  const list = useMemo(() => (period === 'all' ? bets : bets.filter((b) => b.pick_time === period)), [bets, period])

  const run = useMemo(() => {
    const { points, settled } = runningProfit(list)
    const days = new Set(settled.map((b) => b.day))
    const name = (b) => (days.size > 1 ? `${b.horse}, ${shortDay(b.day)} ${offTime(b)}` : `${b.horse} ${offTime(b)}`)
    return {
      points,
      settled,
      labels: points.map((p) => (p.bet ? name(p.bet) : 'Start')),
      xLabels: spread(points.length, (i) => (i === 0 ? 'Start' : days.size > 1 ? shortDay(points[i].bet.day) : offTime(points[i].bet))),
    }
  }, [list])

  const t = totals(list, m.key)
  const value = t.n ? t.pl : null
  const since = start ? ` since ${shortDay(start)}` : ''
  const caption = `${m.key === 'bsp' ? 'The win part at Betfair SP, less 5%,' : `Profit at ${m.label}`}${period === 'all' ? '' : ` on the ${pickLabel(period)} picks`}${since}`
  // Staked and Returned cover the settled bets behind the P/L, so Returned less Staked is the P/L.
  const stats = [
    ['Bets', count(list.length)],
    ['Settled', count(run.settled.length)],
    ['Staked', stake(t.staked)],
    ['Returned', stake(t.staked + t.pl)],
  ]

  return (
    <Panel className="flex-[999_1_640px] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          small
          label="Which picks"
          value={period}
          onChange={setPeriod}
          items={[{ value: 'all', label: <>All{start && <span className="max-sm:hidden"> · since {shortDay(start)}</span>}</> }, ...PERIODS]}
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Price">
          {PRICES.map((o) => (
            <PillButton key={o.key} on={o === m} onClick={() => setMeasure(o.key)}>
              {o.key === 'bsp' ? <>Betfair SP<span className="max-sm:hidden"> · win part</span></> : o.label}
            </PillButton>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <div className="text-[13px] text-[#9BA1AE]">{caption}</div>
        <div
          className="gh-num mt-1.5 text-[44px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[56px]"
          style={{ color: value == null ? C.text : plColor(value) }}
        >
          {pl(value ?? 0)}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-7 gap-y-4 sm:flex sm:flex-wrap">
          {stats.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-[#9BA1AE]">{k}</dt>
              <dd className="gh-num mt-1 text-xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <LineChart
        lines={[
          { name: m.short, values: run.points.map((p) => p[m.key]) },
          { name: PRICES.find((p) => p.key === ghostKey).short, values: run.points.map((p) => p[ghostKey]) },
        ]}
        labels={run.labels}
        xLabels={run.xLabels}
        label={`Running profit at ${m.label}: ${pl(value ?? 0)} after ${count(t.n)} settled`}
      />
    </Panel>
  )
}

// ---- side column: the next bet, counting down, and today in short

function NextBetCard({ bets, extras, today }) {
  const now = useTick(1000)
  const { stake } = useMoney()
  const next = useMemo(() => bets.filter((b) => !isDone(b) && Date.parse(b.off_at) > now).sort(byOff)[0], [bets, now])
  const twin = next && bets.find((b) => b !== next && pairKey(b) === pairKey(next))
  const anyToday = bets.some((b) => b.day === today)

  let body
  if (next) {
    const secs = Math.max(0, Math.round((Date.parse(next.off_at) - now) / 1000))
    const cd = `${Math.floor(secs / 3600)}h ${String(Math.floor(secs / 60) % 60).padStart(2, '0')}m ${String(secs % 60).padStart(2, '0')}s`
    body = (
      <>
        <div className="gh-num mt-2.5 text-[40px] leading-tight font-semibold tracking-[-0.02em]" role="timer" aria-label={`Next bet in ${cd}`}>
          {cd}
        </div>
        <div className="mt-3.5 flex items-center gap-2.5">
          <Cloth cloth={extras.get(pairKey(next))?.runner?.cloth} />
          <div className="min-w-0">
            <div className="truncate text-base font-semibold">{next.horse}</div>
            <div className="truncate text-[13px] text-[#9BA1AE]">
              <span className="gh-num">{offTime(next)}</span> {next.course} · {stake(next.stake)} each-way
              {twin ? ` · picked at ${pickLabel(next.pick_time)} and ${pickLabel(twin.pick_time)}` : ''}
            </div>
          </div>
        </div>
        <div className="mt-[18px] flex justify-between gap-3 border-t border-[#2A3150] pt-3.5 text-[13px]">
          <span className="text-[#9BA1AE]">bet365 · {termsText(next.places, next.ew_frac)}</span>
          <span className="gh-num font-semibold">{takenPrice(next) ?? '—'}</span>
        </div>
      </>
    )
  } else {
    body = (
      <p className="mt-3 text-base font-semibold text-[#E8EAF0]">
        {anyToday ? "All of today's bets have run." : 'No bets yet today.'}
        <span className="mt-1 block text-[13px] font-normal text-[#9BA1AE]">The picks are made at 09:30 and 11:00.</span>
      </p>
    )
  }
  return (
    <section className="rounded-2xl border border-[#2A3150] bg-[linear-gradient(160deg,#1A1F33_0%,#111318_70%)] p-[22px]">
      <CardLabel tone="accent">Next bet</CardLabel>
      {body}
    </section>
  )
}

// The pick times' windows (horses/picks.py): a run after the end doesn't happen.
const WINDOW_END = { '0930': '10:59', '1100': '12:29' }

// How a pick time's run went, in words: 'made 09:36 · 14 races scored', 'due at 09:30', "didn't run".
// short: 'made 09:36 · 14 scored', for the Today card.
function runText(run, pickTime, day, today, now, short = false) {
  if (run) {
    if (run.note === 'no snapshot of prices') return `no bet365 prices at ${pickLabel(pickTime)}, so no picks`
    if (run.note === 'no races') return 'no GB jumps races'
    const scored = Number(run.races_scored) || 0
    return `made ${ukClock(run.made_at)} · ${count(scored)}${short ? '' : ` race${scored === 1 ? '' : 's'}`} scored`
  }
  if (day < today) return 'didn’t run'
  const clock = ukClock(new Date(now).toISOString())
  if (clock < pickLabel(pickTime)) return `due at ${pickLabel(pickTime)}`
  return clock <= WINDOW_END[pickTime] ? 'being made' : 'didn’t run'
}

function TodayCard({ bets, runs, today, now, onMoney, onSize }) {
  const { on, size, stake } = useMoney()
  const list = bets.filter((b) => b.day === today && !isVoid(b))
  const staked = list.reduce((s, b) => s + stakedAt(b), 0)
  const todays = (runs ?? []).filter((r) => r.day === today)
  const scored = Math.max(0, ...todays.map((r) => Number(r.races_scored) || 0))
  const [text, setText] = useState(String(size))
  return (
    <Panel className="p-[22px]">
      <CardLabel>Today</CardLabel>
      <div className="mt-3.5 grid grid-cols-3 gap-3">
        <div><div className="gh-num text-[22px] font-semibold">{count(list.length)}</div><div className="text-xs text-[#9BA1AE]">bets</div></div>
        <div><div className="gh-num text-[22px] font-semibold">{on ? stake(staked) : count(staked)}</div><div className="text-xs text-[#9BA1AE]">{on ? 'staked' : 'units'}</div></div>
        <div><div className="gh-num text-[22px] font-semibold">{todays.length ? count(scored) : '—'}</div><div className="text-xs text-[#9BA1AE]">races scored</div></div>
      </div>
      <ul className="mt-[18px] flex flex-col gap-1.5 border-t border-[#1E2129] pt-3.5 text-[13px]">
        {PICK_TIMES.map((t) => {
          const run = todays.find((r) => r.pick_time === t.value)
          const n = bets.filter((b) => b.day === today && b.pick_time === t.value).length
          return (
            <li key={t.value} className="flex justify-between gap-3">
              <span className="text-[#9BA1AE]">
                <span className="gh-num text-[#E8EAF0]">{t.label}</span> {runText(run, t.value, today, today, now, true)}
              </span>
              {run && <span className="gh-num shrink-0 font-semibold">{count(n)} bet{n === 1 ? '' : 's'}</span>}
            </li>
          )
        })}
      </ul>
      <div className="mt-[18px] flex items-center justify-between gap-3 border-t border-[#1E2129] pt-3.5 text-[13px] text-[#9BA1AE]">
        <span id="hr-money-label">Show in £ at</span>
        <PillButton on={on} onClick={() => onMoney(!on)} aria-describedby="hr-money-label">
          {on ? `£${size.toLocaleString('en-GB')} a unit · on` : 'Units · off'}
        </PillButton>
      </div>
      {on && (
        <label className="mt-3 flex items-center justify-between gap-3 text-[13px] text-[#9BA1AE]">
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
            className="gh-num min-h-9 w-24 rounded-lg border border-[#262A34] bg-[#0A0B0E] px-2.5 text-right text-[13px] text-[#E8EAF0] outline-none focus:border-[#8EA2FF]"
          />
        </label>
      )}
    </Panel>
  )
}

// ---- one day's bets: totals, then each pick time's bets

// The bet365 price through the day: each snapshot's price, the one taken ringed, then the SP.
function PriceTrail({ bet, extra }) {
  const line = priceLine(extra?.prices)
  const sp = spText(bet, extra)
  if (!line.length) return null
  return (
    <div className="mt-3 rounded-[10px] border border-[#1E2129] bg-[#0D0F13] p-3">
      <div className="text-xs text-[#9BA1AE]">bet365 through the day</div>
      <ol className="mt-2 flex flex-wrap gap-1.5">
        {line.map((r) => {
          const taken = r.label === bet.price_label
          return (
            <li
              key={r.label}
              className={`min-w-[52px] rounded-lg px-2 py-1.5 text-center ${taken ? 'bg-[rgb(142_162_255/0.12)] shadow-[inset_0_0_0_1px_#8EA2FF]' : 'bg-[#111318]'}`}
              title={taken ? 'The price taken' : undefined}
            >
              <div className="text-[11px] text-[#6E7584]">{labelShort(r.label)}</div>
              <div className="gh-num text-[13px] font-semibold">{odds(r.b365_win, r.b365_frac)}</div>
            </li>
          )
        })}
        {sp && (
          <li className="min-w-[52px] rounded-lg border border-dashed border-[#262A34] px-2 py-1.5 text-center">
            <div className="text-[11px] text-[#6E7584]">SP</div>
            <div className="gh-num text-[13px] font-semibold">{sp}</div>
          </li>
        )}
      </ol>
    </div>
  )
}

function BetRow({ bet, extra, now, plKey }) {
  const { pl, stake, on } = useMoney()
  const [open, setOpen] = useState(false)
  const pill = betStatus(bet, now, extra?.result)
  const settled = isSettled(bet)
  const voided = isVoid(bet)
  const value = settled ? bet[plKey] : voided ? 0 : null
  const sp = spText(bet, extra)
  const line = priceLine(extra?.prices)
  const id = `hr-bet-${bet.pick_time}-${bet.race_id}-${bet.selection_id}`
  const cell = 'order-3 md:order-none'
  const bog = settled && bet.price_bog != null && Number(bet.price_bog) > Number(bet.b365_price)
  const offTerms = settled && (Number(bet.places_at_off) !== Number(bet.places) || Number(bet.frac_at_off) !== Number(bet.ew_frac))
  const runner = extra?.runner
  const finished = finishText(bet) ?? (pill.provisional ? `${pill.text} on Betfair` : pill.tone === 'due' ? 'result due' : 'to run')
  const detail = [
    ['bet365 (price taken)', `${takenPrice(bet) ?? '—'} at ${ukClock(bet.price_taken_at) || pickLabel(bet.pick_time)}${bog ? ' · paid at SP' : ''}`],
    ['Each-way terms', `${termsText(bet.places, bet.ew_frac)} · ${bet.field_at_pick} runners${offTerms ? ` · at the off ${termsText(bet.places_at_off, bet.frac_at_off)}` : ''}`],
    ['Bookmaker SP', sp ?? (voided ? 'none: didn’t run' : 'with the result')],
    ['Finished', finished],
    ['Betfair', `${exchange(bet.bf_price) ?? '—'} used by the model${bet.bsp != null ? ` · SP ${exchange(bet.bsp)}` : ''}`],
    ['Value · confidence', `${pl(bet.ev)} · ${bet.confidence} of 10`],
    ['Stake', on ? `${stake(bet.stake)} each-way · ${stake(stakedAt(bet))} in all` : `${bet.stake}u each-way · ${stakedAt(bet)} units in all`],
    ['Jockey · trainer', [runner?.jockey, runner?.trainer].filter(Boolean).join(' · ') || '—'],
  ]
  const notes = [
    pill.provisional && 'Provisional: Betfair’s result from the day. The bet is settled the next morning with Sporting Life’s result and the SP.',
    voided && `Void: ${bet.settle_note === 'abandoned' ? 'the race was abandoned' : `${bet.horse} didn’t run`}, so the stake comes back.`,
    bet.rule4 && 'A runner came out after the pick, so bet365 would take a Rule 4 deduction. It isn’t taken off here.',
    bet.dead_heat && 'Dead heat: the part of the stake for the shared place is paid in full, the rest lost.',
    bet.settle_note && !voided && `Note: ${bet.settle_note}.`,
  ].filter(Boolean)

  return (
    <div className="border-t border-[#1A1D24]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="gh-row flex w-full cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-2.5 px-4 py-3.5 text-left md:flex-nowrap md:gap-4 md:px-6"
      >
        <span className="gh-num w-11 shrink-0 font-semibold md:w-12">{offTime(bet)}</span>
        <Cloth cloth={runner?.cloth} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{bet.horse}</span>
          <span className="mt-0.5 block truncate text-[13px] text-[#9BA1AE]">{raceLine(bet)}</span>
        </span>
        <span className="order-1 shrink-0 md:hidden">
          <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
        </span>
        <span className="order-2 h-0 basis-full md:hidden" aria-hidden="true" />
        <ConfidenceBar value={bet.confidence} stake={bet.stake} className={`${cell} w-16 shrink-0 md:w-[110px]`} />
        <span className={`${cell} shrink-0 md:w-[68px] md:text-center`}><EwPill stake={bet.stake} /></span>
        <span className={`${cell} gh-num shrink-0 md:w-[60px] md:text-right`} title="The Betfair price the model used">
          <span className="font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#6E7584] md:hidden">Betfair </span>
          {exchange(bet.bf_price) ?? '—'}
        </span>
        <span className={`${cell} gh-num flex shrink-0 items-center justify-end gap-2 md:w-[124px]`}>
          <span className="max-md:hidden">
            <Sparkline
              points={line.map((r) => ({ v: Number(r.b365_win), mark: r.label === bet.price_label }))}
              label={`bet365 price through the day, from ${odds(line[0]?.b365_win, line[0]?.b365_frac)} to ${odds(line.at(-1)?.b365_win, line.at(-1)?.b365_frac)}`}
            />
          </span>
          <span>
            <span className="font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#6E7584] md:hidden">bet365 </span>
            {takenPrice(bet) ?? '—'}
          </span>
        </span>
        <span className="hidden w-[90px] shrink-0 text-right md:inline-block">
          <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
        </span>
        <span className={`${cell} gh-num ml-auto shrink-0 text-right font-semibold md:ml-0 md:w-[76px]`} style={{ color: voided ? C.faint : plColor(value) }}>
          {pl(value)}
        </span>
      </button>
      {open && (
        <div id={id} className="px-4 pb-[18px] md:pr-6 md:pl-[88px]">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {detail.map(([k, v]) => (
              <div key={k} className="min-w-0 rounded-[10px] border border-[#1E2129] bg-[#0D0F13] p-3">
                <div className="text-xs text-[#9BA1AE]">{k}</div>
                <div className="gh-num mt-1 font-semibold break-words">{v}</div>
              </div>
            ))}
          </div>
          <PriceTrail bet={bet} extra={extra} />
          {notes.map((n) => <p key={n} className="mt-2.5 text-xs text-[#9BA1AE]">{n}</p>)}
        </div>
      )}
    </div>
  )
}

const DAY_CHIPS = 4

function DayBetsCard({ bets, runs, extras, today, now, plKey, plLabel }) {
  const { pl, stake } = useMoney()
  const days = useMemo(
    () => [...new Set([today, ...bets.map((b) => b.day), ...(runs ?? []).map((r) => r.day)])].sort().reverse(),
    [bets, runs, today],
  )
  const [picked, setPicked] = useState(null)
  const day = picked && days.includes(picked) ? picked : today
  const list = bets.filter((b) => b.day === day).sort(byOff)
  const settled = list.filter(isSettled)
  const voided = list.filter(isVoid)
  const done = list.filter(isDone)
  const sum = (key) => {
    const got = settled.filter((b) => b[key] != null)
    return got.length ? got.reduce((t, b) => t + Math.round(Number(b[key]) * 100), 0) / 100 : null
  }
  const atBog = sum('pl_bog')
  const atSp = sum('pl_sp')
  const label = (d) => (d === today ? 'Today' : dayName(d))
  const older = days.slice(DAY_CHIPS)

  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-xl font-semibold">{day === today ? 'Today’s bets' : dayName(day)}</h2>
        {days.length > 1 && (
          <div className="ml-auto flex flex-wrap gap-1.5" role="group" aria-label="Day">
            {days.slice(0, DAY_CHIPS).map((d) => (
              <Chip key={d} on={d === day} onClick={() => setPicked(d)}>{label(d)}</Chip>
            ))}
            {older.length > 0 && (
              <select
                aria-label="An earlier day"
                value={older.includes(day) ? day : ''}
                onChange={(e) => e.target.value && setPicked(e.target.value)}
                className={`min-h-9 cursor-pointer rounded-lg border bg-transparent px-2.5 text-[13px] font-semibold outline-none ${
                  older.includes(day) ? 'border-[#3A3F4C] bg-[#1A1D24] text-[#E8EAF0]' : 'border-[#1E2129] text-[#9BA1AE]'
                }`}
              >
                <option value="">Earlier</option>
                {older.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}
              </select>
            )}
          </div>
        )}
      </div>

      {list.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2.5 px-4 pb-4 md:px-6">
            <Tile label="Bets" value={count(list.length)} />
            <Tile label="Staked" value={stake(list.filter((b) => !isVoid(b)).reduce((s, b) => s + stakedAt(b), 0))} />
            <Tile label={voided.length ? `Settled · ${voided.length} void` : 'Settled'} value={`${done.length} of ${list.length}`} />
            <Tile label="Won" value={count(settled.filter((b) => b.result === 'won').length)} />
            <Tile label="Placed" value={count(settled.filter((b) => b.result === 'won' || b.result === 'placed').length)} />
            <Tile label="P/L at bet365" value={pl(atBog)} color={atBog == null ? C.faint : plColor(atBog)} />
            <Tile label="P/L at SP" value={pl(atSp)} color={atSp == null ? C.faint : plColor(atSp)} />
          </div>
          <ColumnHeads>
            <span className="w-12">Off</span>
            <span className="w-7" />
            <span className="flex-1">Bet</span>
            <span className="w-[110px]">Confidence</span>
            <span className="w-[68px] text-center">Stake</span>
            <span className="w-[60px] text-right">Betfair</span>
            <span className="w-[124px] text-right">bet365</span>
            <span className="w-[90px] text-right">Result</span>
            <span className="w-[76px] text-right" title={`At ${plLabel}`}>P/L</span>
          </ColumnHeads>
        </>
      )}

      {PICK_TIMES.map((t) => {
        const mine = list.filter((b) => b.pick_time === t.value)
        const run = (runs ?? []).find((r) => r.day === day && r.pick_time === t.value)
        const status = runText(run, t.value, day, today, now)
        return (
          <section key={t.value} aria-label={`${t.label} picks`}>
            <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-[#1A1D24] px-4 pt-[18px] pb-2 md:px-6">
              <span className="text-xs font-semibold tracking-[0.08em] text-[#9BA1AE] uppercase">
                {t.label} picks · {mine.length}
              </span>
              <span className="text-xs text-[#6E7584]">{status}</span>
            </h3>
            {mine.map((b) => (
              <BetRow key={`${b.pick_time}|${pairKey(b)}`} bet={b} extra={extras.get(pairKey(b))} now={now} plKey={plKey} />
            ))}
            {mine.length === 0 && (
              <p className="px-4 pb-4 text-sm text-[#9BA1AE] md:px-6">
                {run && !run.note
                  ? 'Nothing worth a bet at these prices.'
                  : !run && status !== 'didn’t run'
                    ? `No bets yet: the ${t.label} picks come shortly after ${t.label}.`
                    : 'No bets.'}
              </p>
            )}
          </section>
        )
      })}
    </Panel>
  )
}

// The Bets tab. bets is every pick (null while loading); extras each pick's card line, result and prices.
export default function BetsTab({ bets, error, extras, runs, today, now, start, onMoney, onSize }) {
  const [period, setPeriod] = useState('all')
  const [measure, setMeasure] = useState('bog')
  const plCol = measure === 'sp' ? 'pl_sp' : 'pl_bog'

  if (error) {
    return (
      <p className="text-sm text-[#FF7A7A]">
        Couldn't load the bets: {error}. If this says horse_bets is missing, run supabase/migration_horses_picks.sql in the Supabase SQL Editor.
      </p>
    )
  }
  if (!bets) return <p className="text-sm text-[#9BA1AE]">Loading the bets…</p>

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-5">
        <Headline bets={bets} start={start} period={period} setPeriod={setPeriod} measure={measure} setMeasure={setMeasure} />
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-5" aria-label="Today">
          <NextBetCard bets={bets} extras={extras} today={today} />
          <TodayCard bets={bets} runs={runs} today={today} now={now} onMoney={onMoney} onSize={onSize} />
        </aside>
      </div>
      <DayBetsCard bets={bets} runs={runs} extras={extras} today={today} now={now} plKey={plCol} plLabel={measure === 'sp' ? 'Bookmaker SP' : 'bet365 · BOG'} />
    </div>
  )
}
