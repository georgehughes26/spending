import { useState } from 'react'
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Panel } from '../greyhounds/ui'
import { dayMonth, longDay, weekday } from '../../lib/health/dates'
import { averageOf } from '../../lib/health/days'
import { healthTheme as T, niceTicks, tick } from './chartTheme'
import { Legend, TooltipBox } from './parts'
import { Note, PartLabel, Title } from './look'

const whole = (v) => Math.round(v).toLocaleString('en-GB')
const short = (v) => (v >= 1000 ? `${v / 1000}k` : v)

export function asTime(hours) {
  const mins = Math.round(hours * 60)
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

const STAGES = [['Deep', 'sleepDeep'], ['REM', 'sleepRem'], ['Light', 'sleepLight']]

// kind: 'line' for a level that drifts up and down, 'bar' for a daily total,
// 'sleep' for the night split into stages. `more` adds lines to the pop-up.
// `soFar` marks numbers still changing today, left out of the average until
// the day is over.
const SECTIONS = [
  ['Sleep', [
    { label: 'Sleep score', key: 'sleep' },
    {
      label: 'Time asleep', key: 'sleepHours', kind: 'sleep', format: asTime,
      more: (p) => [
        ...STAGES.map(([name, key]) => p[key] != null && `${name} ${asTime(p[key])}`),
        p.sleepAwake != null && `Awake ${asTime(p.sleepAwake / 60)}`,
      ],
    },
    { label: 'Overnight HRV', key: 'hrv', unit: ' ms' },
  ]],
  ['Recovery', [
    { label: 'Resting heart rate', key: 'rhr', unit: ' bpm' },
    {
      label: 'Body Battery on waking', key: 'battery',
      more: (p) => [p.batteryHigh != null && `Highest ${p.batteryHigh}`, p.batteryLow != null && `Lowest ${p.batteryLow}`],
    },
    { label: 'Stress', key: 'stress', soFar: true },
  ]],
  ['Activity', [
    {
      label: 'Steps', key: 'steps', kind: 'bar', soFar: true, goalKey: 'stepGoal', hitKey: 'stepsHit',
      more: (p) => [`Goal ${whole(p.stepGoal)}${p.stepsHit ? ', hit' : p.isToday ? '' : ', missed'}`],
    },
    { label: 'Calories burned', key: 'burned', kind: 'bar', soFar: true, more: (p) => [p.burnedActive != null && `${whole(p.burnedActive)} from moving`] },
    {
      label: 'Active minutes', key: 'intensity', kind: 'bar', soFar: true,
      more: (p) => [`${p.moderate ?? 0} moderate, ${p.vigorous ?? 0} vigorous`, p.vigorous > 0 && 'Vigorous counts double'],
    },
  ]],
]

const formatOf = (stat) => stat.format ?? ((v) => `${whole(v)}${stat.unit ?? ''}`)

function StatTip({ active, payload, stat }) {
  const p = payload?.[0]?.payload
  if (!active || !p || p[stat.key] == null) return null
  return (
    <TooltipBox
      title={longDay(p.date)}
      lines={[
        `${formatOf(stat)(p[stat.key])}${stat.soFar && p.isToday ? ' so far' : ''}`,
        ...(stat.more?.(p) ?? []),
        stat.kind !== 'bar' && p.nightOut && 'After a night out',
      ]}
    />
  )
}

function Dot({ cx, cy, payload, value, t, r = 4 }) {
  if (value == null || cx == null || cy == null) return null
  return <circle cx={cx} cy={cy} r={r} fill={payload.nightOut ? t.caution : t.accent} stroke={t.surface} strokeWidth={2} />
}

function Figure({ label, value, stat }) {
  return (
    <div>
      <div className="gh-num text-lg leading-tight font-semibold">{value == null ? '—' : formatOf(stat)(value)}</div>
      <div className="mt-0.5 text-xs text-gh-muted">{label}</div>
    </div>
  )
}

const Tick = ({ x, y, width, index, rows, hitKey, t }) =>
  rows[index]?.[hitKey] ? <path d={`M${x + width / 2 - 4} ${y - 8}l3 3 5-6`} fill="none" stroke={t.ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /> : null

function Mini({ stat, rows, t, wholePlan }) {
  const logged = rows.filter((r) => r[stat.key] != null)
  const today = rows.find((r) => r.isToday)
  const average = averageOf(rows, stat.key, stat.soFar)
  // Days with a different goal are still judged by their own; the line and
  // key show the latest one.
  const goal = stat.goalKey ? rows.filter((r) => !r.future).pop()?.[stat.goalKey] : null
  const judged = logged.filter((r) => !r.isToday || r[stat.hitKey])
  const values = [...logged.map((r) => r[stat.key]), ...(goal ? [goal * 1.1] : [])]
  const fromZero = Boolean(stat.kind)
  const barColor = (r) => (stat.hitKey && !r[stat.hitKey] ? t.muted : t.accent)
  const ticks = !logged.length ? [0, 1]
    : fromZero ? niceTicks(0, Math.max(...values, 1), 3)
      : niceTicks(Math.max(0, Math.min(...values) - 2), Math.max(...values) + 2, 3)
  const bar = { maxBarSize: 20, isAnimationActive: false }
  return (
    <div className="min-w-0">
      <div className="mb-2 text-sm font-semibold">{stat.label}</div>
      {logged.length > 0 && (
        <div className="flex gap-6">
          {today && <Figure stat={stat} value={today[stat.key]} label={stat.soFar ? 'Today so far' : 'Today'} />}
          <Figure stat={stat} value={average} label={wholePlan ? 'Plan average' : 'Week average'} />
        </div>
      )}
      {logged.length === 0 ? (
        <p className="py-8 text-sm text-gh-muted">Nothing from Garmin yet.</p>
      ) : (
        <div className="mt-3 h-28 w-full sm:h-36">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 10, bottom: 0, left: -26 }}>
              <CartesianGrid stroke={t.grid} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(d) => (wholePlan ? dayMonth(d) : weekday(d).slice(0, 2))}
                tick={tick}
                axisLine={false}
                tickLine={false}
                minTickGap={wholePlan ? 24 : 0}
                interval={wholePlan ? 'preserveStartEnd' : 0}
                padding={fromZero ? undefined : { left: 8, right: 8 }}
              />
              <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} interval={0} tickFormatter={short} tick={tick} axisLine={false} tickLine={false} />
              <Tooltip content={<StatTip stat={stat} />} cursor={fromZero ? { fill: t.weekend } : { stroke: t.muted }} />
              {!fromZero && <Line dataKey={stat.key} stroke={t.muted} strokeWidth={2} isAnimationActive={false} dot={<Dot t={t} />} activeDot={<Dot t={t} r={6} />} />}
              {stat.kind === 'bar' && (
                <Bar dataKey={stat.key} radius={[4, 4, 0, 0]} {...bar}>
                  {rows.map((r) => <Cell key={r.date} fill={barColor(r)} fillOpacity={r.isToday && !r[stat.hitKey] ? 0.55 : 1} />)}
                  {stat.hitKey && !wholePlan && <LabelList content={<Tick rows={rows} hitKey={stat.hitKey} t={t} />} />}
                </Bar>
              )}
              {goal && <ReferenceLine y={goal} stroke={t.line} strokeWidth={1.5} strokeDasharray="4 4" />}
              {stat.kind === 'sleep' && STAGES.map(([name, key], i) => (
                <Bar key={key} name={name} dataKey={key} stackId="night" fill={t.sleep[i]} stroke={t.surface} strokeWidth={1} {...bar} />
              ))}
              {stat.kind === 'sleep' && <Bar dataKey="sleepUnsplit" stackId="night" fill={t.muted} {...bar} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
      {stat.hitKey && logged.length > 0 && (
        <>
          <p className="mt-2 text-[13px] text-gh-soft">Goal hit {judged.filter((r) => r[stat.hitKey]).length} of {judged.length} day{judged.length === 1 ? '' : 's'}</p>
          <Legend
            items={[
              { kind: 'bar', color: t.accent, label: wholePlan ? 'Hit' : 'Hit (ticked)' },
              { kind: 'bar', color: t.muted, label: 'Not hit' },
              { kind: 'line', color: t.line, label: `Goal ${whole(goal)}` },
            ]}
          />
        </>
      )}
      {stat.kind === 'sleep' && logged.length > 0 && (
        <Legend
          items={[
            ...(logged.some((r) => r.sleepDeep != null) ? STAGES.map(([name], i) => ({ kind: 'bar', color: t.sleep[i], label: name })) : []),
            ...(logged.some((r) => r.sleepUnsplit != null) ? [{ kind: 'bar', color: t.muted, label: 'Total only' }] : []),
          ]}
        />
      )}
    </div>
  )
}

export default function RecoveryCard({ rows, wholePlan, onNightOut }) {
  const t = T
  const [error, setError] = useState(null)

  const toggle = async (row) => {
    setError(null)
    try {
      await onNightOut(row.date, !row.nightOut)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Panel className="p-5 sm:p-6">
      <Title>Sleep, recovery and activity</Title>
      <Note className="mb-5">From Garmin. Hover or tap a chart for more.</Note>
      <div className="flex flex-col">
        {SECTIONS.map(([name, stats], i) => (
          <section key={name} className={i ? 'mt-6 border-t border-gh-divider pt-5' : ''}>
            <div className="mb-3.5"><PartLabel>{name}</PartLabel></div>
            <div className="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-3">
              {stats.map((stat) => <Mini key={stat.key} stat={stat} rows={rows} t={t} wholePlan={wholePlan} />)}
            </div>
            {name === 'Recovery' && (
              <Legend items={[{ kind: 'dot', color: t.accent, label: 'Normal night' }, { kind: 'dot', color: t.caution, label: 'After a night out' }]} />
            )}
          </section>
        ))}
      </div>
      {!wholePlan && (
        <div className="mt-6 border-t border-gh-divider pt-5">
          <p className="mb-2.5 text-[13px] text-gh-muted">Tap the morning after a night out</p>
          <div className="grid grid-cols-7 gap-1.5 sm:flex">
            {rows.map((r) => (
              <button
                key={r.date}
                type="button"
                disabled={r.future}
                aria-pressed={r.nightOut}
                aria-label={`${longDay(r.date)}: after a night out`}
                onClick={() => toggle(r)}
                className={`min-h-11 cursor-pointer rounded-lg border text-[13px] font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 ${
                  r.nightOut
                    ? 'border-[rgb(245_184_65/0.6)] bg-[rgb(245_184_65/0.14)] text-gh-amber'
                    : 'gh-quiet border-gh-line text-gh-muted'
                }`}
              >
                {weekday(r.date)}
              </button>
            ))}
          </div>
          {error && <p className="mt-2 text-[13px] text-gh-red">{error}</p>}
        </div>
      )}
    </Panel>
  )
}
