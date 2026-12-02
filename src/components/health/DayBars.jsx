import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { useAuth } from '../../context/AuthContext'
import { dayMonth, longDay, weekday } from '../../lib/health/dates'
import { axisTick, chartTheme, niceTicks } from './chartTheme'
import { Legend, Note, TooltipBox } from './parts'

function BarTip({ active, payload, dataKey, missedKey, targetOf, format, missedText }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <TooltipBox
      title={longDay(p.date)}
      lines={[
        p[dataKey] != null ? `${format(p[dataKey])}${p.isToday ? ' so far' : ''}` : 'Not logged',
        `Target ${format(targetOf(p))}`,
        p[missedKey] && missedText,
      ]}
    />
  )
}

// One bar a day against a target line. Used for calories, protein and water,
// so all three read the same way.
export default function DayBars({ title, note, rows, dataKey, missedKey, target, targetOf = () => target, format, short, label = short, metText, missedText, wholePlan }) {
  const { theme } = useAuth()
  const t = chartTheme(theme)
  const logged = rows.filter((r) => r[dataKey] != null)
  const data = rows.map((r) => ({ ...r, targetLine: targetOf(r) }))
  const ticks = niceTicks(0, Math.max(...data.map((r) => Math.max(r.targetLine, r[dataKey] ?? 0))) * 1.08)
  const weekend = rows.filter((r) => r.weekend)
  const targetChanges = rows.some((r) => targetOf(r) !== target)

  return (
    <Card title={title} className="h-full">
      <Note>{note}</Note>
      {logged.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Nothing logged for this week yet.</p>
      ) : (
        <>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 18, right: 8, bottom: 0, left: -8 }}>
                <CartesianGrid stroke={t.grid} vertical={false} />
                {!wholePlan && weekend.length === 2 && <ReferenceArea x1={weekend[0].date} x2={weekend[1].date} fill={t.weekend} fillOpacity={1} />}
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => (wholePlan ? dayMonth(d) : weekday(d))}
                  tick={axisTick(t)}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={wholePlan ? 28 : 0}
                  interval={wholePlan ? 'preserveStartEnd' : 0}
                />
                <YAxis domain={[0, ticks[ticks.length - 1]]} ticks={ticks} tick={axisTick(t)} axisLine={false} tickLine={false} tickFormatter={short} width={52} />
                <Tooltip
                  content={<BarTip dataKey={dataKey} missedKey={missedKey} targetOf={targetOf} format={format} missedText={missedText} />}
                  cursor={{ fill: t.weekend }}
                />
                <Line dataKey="targetLine" type="step" stroke={t.axis} strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />
                <Bar dataKey={dataKey} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                  {rows.map((r) => (
                    <Cell key={r.date} fill={r[missedKey] ? t.missed : t.accent} fillOpacity={r.isToday ? 0.55 : 1} />
                  ))}
                  {!wholePlan && <LabelList dataKey={dataKey} position="top" formatter={(v) => (v == null ? '' : label(v))} style={{ fontSize: 12, fontWeight: 600, fill: t.ink, stroke: t.surface, strokeWidth: 4, paintOrder: 'stroke' }} />}
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <Legend
            items={[
              { kind: 'bar', color: t.accent, label: metText },
              { kind: 'bar', color: t.missed, label: missedText },
              { kind: 'line', color: t.axis, label: `Target ${format(target)}${targetChanges ? ' now' : ''}` },
            ]}
          />
        </>
      )}
    </Card>
  )
}
