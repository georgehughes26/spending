import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { Legend, Note, TooltipBox } from '../health/parts'
import { axisTick, niceTicks } from '../health/chartTheme'
import { count, dayLabel, shortDay, signed } from '../../lib/greyhounds'
import { formatGBP } from '../../utils/format'
import { DASH, ghTheme } from './ghTheme'

const pounds = (v) => formatGBP(v, { pence: Math.abs(v) < 10 && v % 1 !== 0 })
const yAxis = (t, ticks) => ({
  domain: [ticks[0], ticks[ticks.length - 1]], ticks, interval: 0, tickFormatter: pounds,
  tick: axisTick(t), axisLine: false, tickLine: false, width: 62,
})
const xAxis = (t) => ({
  dataKey: 'day', tickFormatter: (d) => (d === 'start' ? 'Start' : shortDay(d)),
  tick: axisTick(t), axisLine: false, tickLine: false, minTickGap: 28,
})

const PICKERS = [
  { key: 'modelTotal', label: 'Model', color: ghTheme.model, dash: DASH.model, width: 2.5 },
  { key: 'favTotal', label: 'Favourite', color: ghTheme.fav, dash: DASH.fav, width: 2 },
  { key: 'rpTotal', label: 'Racing Post', color: ghTheme.rp, dash: DASH.rp, width: 2 },
]

// A legend that shows each line's pattern and where it ended up. Anything else in the key
// (such as a shaded area) comes in as children.
export function LineKey({ items, format = signed, children }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-300">
      {items.map((p) => (
        <li key={p.key} className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden="true">
            <line x1="1" y1="4" x2="21" y2="4" stroke={p.color} strokeWidth="2.5" strokeDasharray={p.dash} strokeLinecap="round" />
          </svg>
          {p.label} <span className="font-semibold text-zinc-100 tabular-nums">{format(p.end)}</span>
        </li>
      ))}
      {children}
    </ul>
  )
}

function RunningTip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  if (p.day === 'start') return <TooltipBox title="Start" lines={['£0.00 each']} />
  return (
    <TooltipBox
      title={dayLabel(p.day)}
      lines={[
        `Model ${signed(p.modelTotal)}`,
        `Favourite ${signed(p.favTotal)}`,
        p.rpTotal != null && `Racing Post ${signed(p.rpTotal)}${p.rpN ? '' : ' (no picks that day)'}`,
        p.n ? `That day: model ${signed(p.model)} from ${count(p.n)} races` : 'No counted races that day',
      ]}
    />
  )
}

export function RunningProfitCard({ series }) {
  const t = ghTheme
  const hasRp = series.some((p) => p.rpTotal != null)
  const points = [{ day: 'start', modelTotal: 0, favTotal: 0, rpTotal: hasRp ? 0 : null }, ...series]
  const values = points.flatMap((p) => [p.modelTotal, p.favTotal, p.rpTotal]).filter((v) => v != null)
  const ticks = niceTicks(Math.min(0, ...values), Math.max(1, ...values))
  const lines = PICKERS.filter((p) => p.key !== 'rpTotal' || hasRp)
  const last = series.at(-1) ?? {}
  return (
    <Card title="Profit over time" className="h-full">
      <Note>£1 on every pick at the starting price, added up day by day.</Note>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis {...xAxis(t)} padding={{ left: 8, right: 8 }} />
            <YAxis {...yAxis(t, ticks)} />
            <Tooltip content={<RunningTip />} cursor={{ stroke: t.muted }} />
            <ReferenceLine y={0} stroke={t.axis} />
            {lines.map((p) => (
              <Line
                key={p.key}
                dataKey={p.key}
                type="linear"
                stroke={p.color}
                strokeWidth={p.width}
                strokeDasharray={p.dash}
                dot={false}
                activeDot={{ r: 5, fill: p.color, stroke: t.surface, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <LineKey items={lines.map((p) => ({ ...p, end: last[p.key] ?? 0 }))} />
    </Card>
  )
}

function DayTip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return <TooltipBox title={dayLabel(p.day)} lines={[signed(p.model), p.n ? `${count(p.wins)} won from ${count(p.n)} races` : 'No counted races']} />
}

export function DailyProfitCard({ series }) {
  const t = ghTheme
  const values = series.map((p) => p.model)
  const ticks = niceTicks(Math.min(0, ...values) * 1.1, Math.max(1, ...values) * 1.1)
  return (
    <Card title="Model's profit by day" className="h-full">
      <Note>Each day's £1 picks added up. Up days in green, down days in red.</Note>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={series} margin={{ top: 10, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis {...xAxis(t)} />
            <YAxis {...yAxis(t, ticks)} />
            <Tooltip content={<DayTip />} cursor={{ fill: t.weekend }} />
            <ReferenceLine y={0} stroke={t.axis} />
            <Bar dataKey="model" maxBarSize={28} radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {series.map((p) => <Cell key={p.day} fill={p.model < 0 ? t.lost : t.won} />)}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ kind: 'bar', color: t.won, label: 'Up or level that day' }, { kind: 'bar', color: t.lost, label: 'Down that day' }]} />
    </Card>
  )
}
