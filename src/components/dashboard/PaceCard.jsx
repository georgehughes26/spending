import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { dayMonth, longDay } from '../../lib/health/dates'
import { axisTick, chartTheme, niceTicks } from '../health/chartTheme'
import { Legend, Note, TooltipBox } from '../health/parts'
import { gbp } from './format'

function Tip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <TooltipBox
      title={longDay(p.date)}
      lines={[
        p.spent != null && `Spent that day ${gbp(p.day)}`,
        p.spent != null && `Total so far ${gbp(p.spent)}`,
        p.normal != null && `A normal month by now ${gbp(p.normal)}`,
      ]}
    />
  )
}

function Stat({ label, value, note }) {
  return (
    <div>
      <dt className="text-xs text-gh-muted">{label}</dt>
      <dd className="gh-num mt-1 text-lg font-semibold text-gh-ink">{value}</dd>
      {note && <dd className="mt-0.5 text-xs text-gh-faint">{note}</dd>}
    </div>
  )
}

// Your running total through the pay month, against a normal month spread evenly.
export default function PaceCard({ series, pace }) {
  const t = chartTheme
  const biggest = series.filter((p) => p.day > 0).reduce((b, p) => (!b || p.day > b.day ? p : b), null)
  const ticks = niceTicks(0, Math.max(1, ...series.map((p) => Math.max(p.spent ?? 0, p.normal ?? 0))))
  return (
    <Card title="Spending pace" className="h-full">
      <Note>
        {pace.normal == null
          ? 'Your running total this pay month. A normal month shows here once you have a past month logged.'
          : `Your running total, against a normal month (your last ${pace.normalMonths} averaged, ${gbp(pace.normal)}) spread evenly. Not counting fixed costs.`}
      </Note>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={series} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="paceFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={t.accent} stopOpacity={0.3} />
                <stop offset="100%" stopColor={t.accent} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis dataKey="date" tickFormatter={dayMonth} tick={axisTick(t)} axisLine={false} tickLine={false} minTickGap={28} />
            <YAxis domain={[0, ticks.at(-1)]} ticks={ticks} interval={0} tickFormatter={gbp} tick={axisTick(t)} axisLine={false} tickLine={false} width={58} />
            <Tooltip content={<Tip />} cursor={{ stroke: t.muted }} />
            <Line dataKey="normal" type="linear" stroke={t.muted} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            <Area dataKey="spent" type="linear" stroke={t.accent} strokeWidth={2} fill="url(#paceFill)" connectNulls={false} dot={false} activeDot={{ r: 5, fill: t.accent, stroke: t.surface, strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ kind: 'line', color: t.accent, label: 'This month' }, { kind: 'line', color: t.muted, label: 'A normal month' }]} />
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-gh-line pt-4 text-sm sm:grid-cols-3">
        <Stat label="Biggest day" value={biggest ? gbp(biggest.day) : '—'} note={biggest ? longDay(biggest.date) : 'Nothing spent yet'} />
        <Stat label="Average day so far" value={gbp(pace.spent / pace.day)} note={`Over ${pace.day} day${pace.day === 1 ? '' : 's'}`} />
        <Stat label="A normal day" value={pace.normal == null ? '—' : gbp(pace.normal / pace.days)} note={pace.normal == null ? null : `${gbp(pace.normal)} over ${pace.days} days`} />
      </dl>
    </Card>
  )
}
