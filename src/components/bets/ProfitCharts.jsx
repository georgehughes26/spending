import { useId } from 'react'
import { Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { useAuth } from '../../context/AuthContext'
import { addDays, dayMonth, longDay } from '../../lib/health/dates'
import { signed } from '../../lib/bets'
import { formatGBP } from '../../utils/format'
import { axisTick, chartTheme, niceTicks } from '../health/chartTheme'
import { Legend, Note, TooltipBox } from '../health/parts'

const pounds = (v) => formatGBP(v, { pence: v % 1 !== 0 })
const countText = (n) => `${n} bet${n === 1 ? '' : 's'}`
const ticksFor = (values) => niceTicks(Math.min(0, ...values), Math.max(1, ...values))
const axis = (t, ticks) => ({
  domain: [ticks[0], ticks[ticks.length - 1]], ticks, interval: 0, tickFormatter: pounds,
  tick: axisTick(t), axisLine: false, tickLine: false, width: 58,
})

function RunningTip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  if (p.date === 'start') return <TooltipBox title="Start" lines={['£0.00']} />
  return <TooltipBox title={longDay(p.date)} lines={[`Running total ${signed(p.total)}`, p.count > 0 ? `That day ${signed(p.day)} from ${countText(p.count)}` : 'No bets']} />
}

// A dot marks each day you had a bet on.
function BetDot({ cx, cy, payload, t }) {
  if (!payload?.count || cx == null || cy == null) return null
  return <circle cx={cx} cy={cy} r={4} fill={payload.day < 0 ? t.missed : t.accent} stroke={t.surface} strokeWidth={2} />
}

export function RunningProfitCard({ points }) {
  const { theme } = useAuth()
  const t = chartTheme(theme)
  const fill = useId().replaceAll(':', '')
  const values = points.map((p) => p.total)
  const high = Math.max(0, ...values)
  const low = Math.min(0, ...values)
  // How far down the filled shape the £0 line sits.
  const zero = high === low ? 1 : high / (high - low)
  const ticks = ticksFor(values)
  return (
    <Card title="Running profit" className="h-full">
      <Note>Your total after each day.</Note>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
                <stop offset={zero} stopColor={t.accent} stopOpacity={0.22} />
                <stop offset={zero} stopColor={t.missed} stopOpacity={0.22} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis dataKey="date" tickFormatter={(d) => (d === 'start' ? 'Start' : dayMonth(d))} tick={axisTick(t)} axisLine={false} tickLine={false} minTickGap={24} padding={{ left: 10, right: 10 }} />
            <YAxis {...axis(t, ticks)} />
            <Tooltip content={<RunningTip />} cursor={{ stroke: t.muted }} />
            <ReferenceLine y={0} stroke={t.axis} />
            <Area dataKey="total" type="linear" baseValue={0} stroke={t.ink} strokeWidth={2} fill={`url(#${fill})`} isAnimationActive={false} dot={<BetDot t={t} />} activeDot={{ r: 6, fill: t.ink, stroke: t.surface, strokeWidth: 2 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ kind: 'dot', color: t.accent, label: 'Up or level that day' }, { kind: 'dot', color: t.missed, label: 'Down that day' }]} />
    </Card>
  )
}

function WeekTip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return <TooltipBox title={`${dayMonth(p.week)} to ${dayMonth(addDays(p.week, 6))}`} lines={[signed(p.profit), p.count ? countText(p.count) : 'No bets']} />
}

// Above the bar for a profit, below it for a loss, so it never sits on £0.
function WeekLabel({ x, y, width, height, value, t }) {
  if (!value) return null
  const top = Math.min(y, y + height)
  const bottom = Math.max(y, y + height)
  return (
    <text x={x + width / 2} y={value > 0 ? top - 6 : bottom + 14} textAnchor="middle" fontSize={12} fontWeight={600} fill={t.ink} stroke={t.surface} strokeWidth={4} paintOrder="stroke">
      {formatGBP(value, { showSign: true })}
    </text>
  )
}

export function WeeklyProfitCard({ weeks }) {
  const { theme } = useAuth()
  const t = chartTheme(theme)
  const values = weeks.map((w) => w.profit)
  const ticks = niceTicks(Math.min(0, ...values) * 1.15, Math.max(1, ...values) * 1.15)
  return (
    <Card title="Profit by week" className="h-full">
      <Note>Weeks start on Monday.</Note>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={weeks} margin={{ top: 16, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis dataKey="week" tickFormatter={dayMonth} tick={axisTick(t)} axisLine={false} tickLine={false} minTickGap={16} />
            <YAxis {...axis(t, ticks)} />
            <Tooltip content={<WeekTip />} cursor={{ fill: t.weekend }} />
            <ReferenceLine y={0} stroke={t.axis} />
            <Bar dataKey="profit" maxBarSize={36} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {weeks.map((w) => <Cell key={w.week} fill={w.profit < 0 ? t.missed : t.accent} />)}
              {weeks.length <= 8 && <LabelList dataKey="profit" content={<WeekLabel t={t} />} />}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ kind: 'bar', color: t.accent, label: 'Profit' }, { kind: 'bar', color: t.missed, label: 'Loss' }]} />
    </Card>
  )
}
