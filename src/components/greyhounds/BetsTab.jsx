import { useEffect, useMemo, useState } from 'react'
import { betStatus, bogApplies, count, dayBets, isSettled, isVoid, odds, priceTotals, raceTime, runningProfit, shortDay, spPending } from '../../lib/greyhounds'
import { weekday } from '../../lib/health/dates'
import {
  C,
  CardLabel,
  ChanceBar,
  Chip,
  ColumnHeads,
  Panel,
  PillButton,
  Segmented,
  StakePill,
  StatusPill,
  Tile,
  Trap,
  plColor,
  useMoney,
} from './ui'

const byTime = (a, b) => Date.parse(a.race_dt) - Date.parse(b.race_dt) || a.race_id.localeCompare(b.race_id)
const dayName = (d) => `${weekday(d)} ${shortDay(d)}`
const monthName = (m, style) => new Intl.DateTimeFormat('en-GB', { month: style, timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
const firstPrice = (b) => (b.b365 == null ? null : b.b365_frac || odds(b.b365))
const spText = (b) => b.bookie_sp_text || (b.bookie_sp != null ? odds(b.bookie_sp) : null)
const raceLine = (b) => [b.track, [b.grade, b.distance && `${b.distance}m`].filter(Boolean).join(' ')].filter(Boolean).join(' · ')

// The live prices and the 2026 test's: the gh_bets column (live) or bet_test field (test) each is scored in.
const LIVE = [
  { value: 'b365', label: 'bet365 · BOG', pl: 'pl_b365' },
  { value: 'bookie', label: 'Bookmaker SP', pl: 'pl_bookie' },
]
const TEST = [
  { value: 'bf_sp', label: 'Betfair SP' },
  { value: 'bookie_sp', label: 'Bookmaker SP' },
]

// A row's status as a pill: Won / Lost / Void / To run / Result due.
function betPill(bet, now) {
  const label = betStatus(bet, now).label
  if (bet.status === 'won') return { tone: 'won', text: 'Won' }
  if (bet.status === 'lost') return { tone: 'lost', text: 'Lost' }
  if (isVoid(bet)) return { tone: 'off', text: 'Void' }
  return label === 'Result due' ? { tone: 'due', text: 'Result due' } : { tone: 'run', text: 'To run' }
}

function useTick(ms) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

// ---- the running-profit chart: the chosen price bold, the other faint, a dashed zero line

const W = 600
const H = 170

function ProfitChart({ points, ghost, xLabels, label }) {
  const { pl } = useMoney()
  const [hover, setHover] = useState(null)
  const n = points.length
  const vals = [...points.map((p) => p.v), ...(ghost ?? []), 0]
  const mx = Math.max(...vals)
  const mn = Math.min(...vals)
  const X = (i) => (n <= 1 ? W / 2 : (i / (n - 1)) * W)
  const Y = (v) => 160 - ((v - mn) / (mx - mn || 1)) * 150
  const path = (a) => a.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ')
  const line = path(points.map((p) => p.v))
  const area = n > 1 ? `${line} L${W} ${Y(0).toFixed(1)} L0 ${Y(0).toFixed(1)} Z` : ''
  const h = hover != null && hover < n ? hover : n - 1
  const at = points[h]

  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (n > 1 && r.width > 0) setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))))
  }

  return (
    <div className="mt-5">
      <div className="gh-num h-[22px] truncate text-[13px] text-[#C9CEDA]" aria-live="polite">
        {at && (
          <>
            {at.label} · {pl(at.v)}<span className="max-sm:hidden"> running</span> total
          </>
        )}
      </div>
      <div className="relative h-[190px]">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block h-full w-full touch-pan-y"
          role="img"
          aria-label={`Running profit at ${label}: ${pl(points.at(-1)?.v ?? 0)} after ${count(n - 1)} settled`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setHover(null)}
        >
          <line x1="0" x2={W} y1={Y(0)} y2={Y(0)} stroke="#2A2E38" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          {area && <path d={area} fill="rgb(142 162 255 / 0.10)" />}
          {ghost && n > 1 && <path d={path(ghost)} fill="none" stroke="#3A3F4C" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          {n > 1 && <path d={line} fill="none" stroke={C.accent} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        </svg>
        {at && (
          <span
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#111318]"
            style={{ left: `${(X(h) / W) * 100}%`, top: `${(Y(at.v) / H) * 100}%`, background: C.accent }}
            aria-hidden="true"
          />
        )}
      </div>
      <div className="mt-2 flex justify-between text-xs text-[#6E7584]">
        {xLabels.map((x, i) => <span key={i}>{x}</span>)}
      </div>
    </div>
  )
}

// Up to six labels, evenly spread across the points.
function spread(n, labelAt) {
  if (n <= 1) return []
  const k = Math.min(n, 6)
  return Array.from({ length: k }, (_, j) => labelAt(Math.round((j * (n - 1)) / (k - 1))))
}

// ---- the headline: one big number, its price, and how it got there

function Headline({ bets, test, liveStart, period, setPeriod, measure, setMeasure }) {
  const { pl, stake } = useMoney()
  const isTest = period === 'test' && test
  const opts = isTest ? TEST : LIVE
  const m = opts.find((o) => o.value === measure[isTest ? 'test' : 'live']) ?? opts[0]
  const other = opts.find((o) => o !== m)

  const live = useMemo(() => {
    const { points, settled } = runningProfit(bets)
    const carry = (key) => {
      let last = 0
      return points.map((p) => (p[key] != null ? (last = p[key]) : last))
    }
    const days = new Set(settled.map((b) => b.day))
    const name = (b) => (days.size > 1 ? `${b.dog}, ${shortDay(b.day)} ${raceTime(b)}` : `${b.dog} ${raceTime(b)}`)
    return {
      settled,
      series: { b365: carry('b365'), bookie: carry('bookie') },
      labels: points.map((p) => (p.bet ? name(p.bet) : 'Start')),
      xLabels: spread(points.length, (i) => (i === 0 ? 'Start' : days.size > 1 ? shortDay(points[i].bet.day) : raceTime(points[i].bet))),
      totals: priceTotals(bets),
    }
  }, [bets])

  let points, ghost, xLabels, value, caption, stats
  let note = null
  if (isTest) {
    const months = test.months ?? []
    // The month figures are each rounded to 0.1, so they can add up to 0.1 off the test's own total: the line
    // ends on that total, so the chart and the big number always agree.
    const run = (key) => {
      let t = 0
      const out = months.map((x) => (t = Math.round((t + Number(x[key] || 0)) * 100) / 100))
      if (out.length && test[key] != null) out[out.length - 1] = Number(test[key])
      return out
    }
    const mine = run(m.value)
    points = months.map((x, i) => ({ v: mine[i], label: `${monthName(x.month, 'long')} 2026` }))
    ghost = run(other.value)
    xLabels = spread(months.length, (i) => monthName(months[i].month, 'short'))
    value = Number(test[m.value])
    caption = `Profit at ${m.label}, 2026 walk-forward test`
    stats = [
      ['Bets', count(test.bets)],
      ['Won', count(test.won)],
      ['Staked', stake(test.staked)],
      ['Returned', stake(Number(test.staked) + value)],
    ]
  } else {
    const key = m.value
    points = live.series[key].map((v, i) => ({ v, label: live.labels[i] }))
    ghost = live.series[other.value]
    xLabels = live.xLabels
    const t = live.totals[key]
    value = t.n ? t.pl : null
    caption = `Profit at ${m.label} since ${shortDay(liveStart)}`
    if (t.atB365) note = `${count(t.atB365)} winner${t.atB365 === 1 ? '' : 's'} counted at bet365’s price until ${t.atB365 === 1 ? 'its SP is' : 'their SPs are'} in.`
    // Staked and Returned cover the settled bets behind the P/L, so Returned less Staked is the P/L.
    stats = [
      ['Bets', count(bets.length)],
      ['Settled', count(live.settled.length)],
      ['Staked', stake(t.staked)],
      ['Returned', stake(t.staked + t.pl)],
    ]
  }

  return (
    <Panel className="flex-[999_1_640px] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          small
          label="Live bets or the 2026 test"
          value={isTest ? 'test' : 'live'}
          onChange={setPeriod}
          items={[
            { value: 'live', label: `Live · since ${shortDay(liveStart)}` },
            ...(test ? [{ value: 'test', label: '2026 test' }] : []),
          ]}
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Price">
          {opts.map((o) => (
            <PillButton key={o.value} on={o === m} onClick={() => setMeasure((s) => ({ ...s, [isTest ? 'test' : 'live']: o.value }))}>
              {o.label}
            </PillButton>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <div className="min-w-0">
          <div className="text-[13px] text-[#9BA1AE]">{caption}</div>
          <div
            className="gh-num mt-1.5 text-[44px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[56px]"
            style={{ color: value == null ? C.text : plColor(value) }}
          >
            {pl(value ?? 0)}
          </div>
          {note && <div className="mt-1.5 text-xs text-[#9BA1AE]">{note}</div>}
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

      <ProfitChart points={points} ghost={ghost} xLabels={xLabels} label={m.label} />
    </Panel>
  )
}

// ---- side column: the next bet, counting down, and today in short

function NextBetCard({ bets, today }) {
  const now = useTick(1000)
  const { stake } = useMoney()
  const next = useMemo(() => bets.filter((b) => Date.parse(b.race_dt) > now).sort(byTime)[0], [bets, now])
  const anyToday = bets.some((b) => b.day === today)

  let body
  if (next) {
    const secs = Math.max(0, Math.round((Date.parse(next.race_dt) - now) / 1000))
    const cd = `${Math.floor(secs / 3600)}h ${String(Math.floor(secs / 60) % 60).padStart(2, '0')}m ${String(secs % 60).padStart(2, '0')}s`
    body = (
      <>
        <div className="gh-num mt-2.5 text-[40px] leading-tight font-semibold tracking-[-0.02em]" role="timer" aria-label={`Next bet in ${cd}`}>
          {cd}
        </div>
        <div className="mt-3.5 flex items-center gap-2.5">
          <Trap trap={next.trap} />
          <div className="min-w-0">
            <div className="truncate text-base font-semibold">{next.dog}</div>
            <div className="text-[13px] text-[#9BA1AE]">
              <span className="gh-num">{raceTime(next)}</span> {next.track} · {stake(next.stake)}
            </div>
          </div>
        </div>
        <div className="mt-[18px] flex justify-between border-t border-[#2A3150] pt-3.5 text-[13px]">
          <span className="text-[#9BA1AE]">bet365</span>
          <span className={`gh-num font-semibold ${next.b365 == null ? 'text-[#9BA1AE]' : ''}`}>{firstPrice(next) ?? 'not priced yet'}</span>
        </div>
      </>
    )
  } else {
    body = (
      <p className="mt-3 text-base font-semibold text-[#E8EAF0]">
        {anyToday ? "All of today's bets have run." : 'No bets yet today.'}
        <span className="mt-1 block text-[13px] font-normal text-[#9BA1AE]">
          {anyToday ? 'Tomorrow’s picks come from about 9am.' : 'The picks come from about 9am.'}
        </span>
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

function TodayCard({ bets, today, onMoney, onSize }) {
  const { on, size, stake } = useMoney()
  const list = bets.filter((b) => b.day === today)
  const staked = list.reduce((s, b) => s + Number(b.stake), 0)
  const priced = list.filter((b) => b.b365 != null).length
  const [text, setText] = useState(String(size))
  return (
    <Panel className="p-[22px]">
      <CardLabel>Today</CardLabel>
      <div className="mt-3.5 grid grid-cols-3 gap-3">
        <div><div className="gh-num text-[22px] font-semibold">{count(list.length)}</div><div className="text-xs text-[#9BA1AE]">bets</div></div>
        <div><div className="gh-num text-[22px] font-semibold">{on ? stake(staked) : count(staked)}</div><div className="text-xs text-[#9BA1AE]">{on ? 'staked' : 'units'}</div></div>
        <div><div className="gh-num text-[22px] font-semibold">{priced}/{list.length}</div><div className="text-xs text-[#9BA1AE]">priced</div></div>
      </div>
      <div className="mt-[18px] flex items-center justify-between gap-3 border-t border-[#1E2129] pt-3.5 text-[13px] text-[#9BA1AE]">
        <span id="gh-money-label">Show in £ at</span>
        <PillButton on={on} onClick={() => onMoney(!on)} aria-describedby="gh-money-label">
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

// ---- one day's bets: totals, then the races still to run, then the settled ones

function BetRow({ bet, now, plKey }) {
  const { pl, stake, on } = useMoney()
  const [open, setOpen] = useState(false)
  const pill = betPill(bet, now)
  const first = firstPrice(bet)
  const sp = spText(bet)
  const settled = isSettled(bet)
  const nonRunner = isVoid(bet)
  const value = settled ? bet[plKey] : nonRunner ? 0 : null
  const provisional = settled && bet.result !== 'official'
  const id = `gh-bet-${bet.race_id}`
  const cell = 'order-3 md:order-none'
  const detail = [
    ['bet365 (first price)', first ? `${first} at ${bet.b365_at}${bogApplies(bet) ? ' · paid at SP' : ''}` : 'not priced'],
    ['Bookmaker SP', sp ? `${sp} · ${bet.result === 'official' ? 'official' : 'provisional'}` : nonRunner ? 'none: didn’t run' : spPending(bet) ? 'to come · counted at bet365’s price till then' : settled ? 'to come' : 'after the race'],
    ['Winner', bet.winner || (pill.tone === 'due' ? 'result due' : 'to run')],
    ['Stake', on ? stake(bet.stake) : `${bet.stake} unit${Number(bet.stake) === 1 ? '' : 's'}`],
  ]
  return (
    <div className="border-t border-[#1A1D24]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="gh-row flex w-full cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-2.5 px-4 py-3.5 text-left md:flex-nowrap md:gap-4 md:px-6"
      >
        <span className="gh-num w-11 shrink-0 font-semibold md:w-12">{raceTime(bet)}</span>
        <Trap trap={bet.trap} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{bet.dog}</span>
          <span className="mt-0.5 block truncate text-[13px] text-[#9BA1AE]">{raceLine(bet)}</span>
        </span>
        <span className="order-1 shrink-0 md:hidden">
          <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
        </span>
        <span className="order-2 h-0 basis-full md:hidden" aria-hidden="true" />
        <ChanceBar chance={bet.chance} stake={bet.stake} className={`${cell} w-16 shrink-0 md:w-[120px]`} />
        <span className={`${cell} shrink-0 md:w-14 md:text-center`}><StakePill stake={bet.stake} /></span>
        <span className={`${cell} gh-num shrink-0 md:w-[110px] md:text-right`}>
          <span className="font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#6E7584] md:hidden">bet365 </span>
          {first ?? '—'}
        </span>
        <span className={`${cell} gh-num shrink-0 md:w-[104px] md:text-right`}>
          <span className="font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#6E7584] md:hidden">SP </span>
          {sp ?? '—'}
        </span>
        <span className="hidden w-[90px] shrink-0 text-right md:inline-block">
          <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
        </span>
        <span className={`${cell} gh-num ml-auto shrink-0 text-right font-semibold md:ml-0 md:w-[76px]`} style={{ color: nonRunner ? C.faint : plColor(value) }}>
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
          {nonRunner && (
            <p className="mt-2.5 text-xs text-[#9BA1AE]">
              Void: {bet.dog} didn’t run, so the stake comes back. A reserve running from its trap doesn’t count, win or lose.
            </p>
          )}
          {provisional && (
            <p className="mt-2.5 text-xs text-[#9BA1AE]">
              Provisional: the result and SP are bet365’s from the day. GBGB’s official result replaces them the next morning.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

const DAY_CHIPS = 4

function DayBetsCard({ bets, today, now, plKey, plLabel }) {
  const { pl, stake } = useMoney()
  const days = useMemo(() => [...new Set(bets.map((b) => b.day))].sort().reverse(), [bets])
  const [picked, setPicked] = useState(null)
  const day = picked && days.includes(picked) ? picked : days.includes(today) ? today : days[0]
  const list = day ? dayBets(bets, day) : []
  const settled = list.filter(isSettled)
  const voided = list.filter(isVoid)
  const done = list.filter((b) => isSettled(b) || isVoid(b))
  const toRun = list.filter((b) => !isSettled(b) && !isVoid(b))
  const sum = (key) => {
    const got = settled.filter((b) => b[key] != null)
    return got.length ? got.reduce((t, b) => t + Math.round(Number(b[key]) * 100), 0) / 100 : null
  }
  const atB365 = sum('pl_b365')
  const atSp = sum('pl_bookie')
  const label = (d) => (d === today ? 'Today' : dayName(d))
  const older = days.slice(DAY_CHIPS)

  return (
    <Panel className="py-2">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-xl font-semibold">{!day || day === today ? 'Today’s bets' : dayName(day)}</h2>
        {days.length > 0 && (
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

      {list.length === 0 ? (
        <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#9BA1AE] md:px-6">No bets yet today. The picks come from about 9am.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2.5 px-4 pb-4 md:px-6">
            <Tile label="Bets" value={count(list.length)} />
            <Tile label="Staked" value={stake(list.filter((b) => !isVoid(b)).reduce((s, b) => s + Number(b.stake), 0))} />
            <Tile label={voided.length ? `Settled · ${voided.length} void` : 'Settled'} value={`${done.length} of ${list.length}`} />
            <Tile label="Won" value={count(settled.filter((b) => b.status === 'won').length)} />
            <Tile label="P/L at bet365" value={pl(atB365)} color={atB365 == null ? C.faint : plColor(atB365)} />
            <Tile label="P/L at SP" value={pl(atSp)} color={atSp == null ? C.faint : plColor(atSp)} />
          </div>
          <ColumnHeads>
            <span className="w-12">Time</span>
            <span className="w-7" />
            <span className="flex-1">Bet</span>
            <span className="w-[120px]">Chance</span>
            <span className="w-14 text-center">Units</span>
            <span className="w-[110px] text-right">bet365</span>
            <span className="w-[104px] text-right">Bookmaker SP</span>
            <span className="w-[90px] text-right">Result</span>
            <span className="w-[76px] text-right" title={`At ${plLabel}`}>P/L</span>
          </ColumnHeads>
          {toRun.map((b) => <BetRow key={b.race_id} bet={b} now={now} plKey={plKey} />)}
          {done.length > 0 && (
            <>
              <h3 className="border-t border-[#1A1D24] px-4 pt-[18px] pb-2 text-xs font-semibold tracking-[0.08em] text-[#9BA1AE] uppercase md:px-6">
                Settled · {done.length}
              </h3>
              {done.map((b) => <BetRow key={b.race_id} bet={b} now={now} plKey={plKey} />)}
            </>
          )}
        </>
      )}
    </Panel>
  )
}

// The Bets tab. bets is every live bet (null while loading).
export default function BetsTab({ bets, error, today, now, liveStart, test, onMoney, onSize }) {
  const [period, setPeriod] = useState('live')
  const [measure, setMeasure] = useState({ live: 'b365', test: 'bf_sp' })
  const live = LIVE.find((o) => o.value === measure.live) ?? LIVE[0]

  if (error) {
    return (
      <p className="text-sm text-[#FF7A7A]">
        Couldn't load the bets: {error}. If this says gh_bets is missing, run supabase/migration_greyhounds.sql in the Supabase SQL Editor.
      </p>
    )
  }
  if (!bets) return <p className="text-sm text-[#9BA1AE]">Loading the bets…</p>

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-5">
        <Headline
          bets={bets}
          test={test?.months?.length ? test : null}
          liveStart={liveStart}
          period={period}
          setPeriod={setPeriod}
          measure={measure}
          setMeasure={setMeasure}
        />
        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-5" aria-label="Today">
          <NextBetCard bets={bets} today={today} />
          <TodayCard bets={bets} today={today} onMoney={onMoney} onSize={onSize} />
        </aside>
      </div>
      <DayBetsCard bets={bets} today={today} now={now} plKey={live.pl} plLabel={live.label} />
    </div>
  )
}
