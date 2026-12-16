import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Panel } from '../greyhounds/ui'
import { dayMonth, longDay, weekday } from '../../lib/health/dates'
import { barLabel, chartTheme as T, niceTicks, tick } from './chartTheme'
import { Legend, TooltipBox } from './parts'
import { Note, Title } from './look'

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
  const t = T
  const logged = rows.filter((r) => r[dataKey] != null)
  const data = rows.map((r) => ({ ...r, targetLine: targetOf(r) }))
  const ticks = niceTicks(0, Math.max(...data.map((r) => Math.max(r.targetLine, r[dataKey] ?? 0))) * 1.08)
  const weekend = rows.filter((r) => r.weekend)
  const targetChanges = rows.some((r) => targetOf(r) !== target)

  return (
    <Panel className="flex h-full flex-col p-5 sm:p-6">
      <Title>{title}</Title>
      <Note>{note}</Note>
      {logged.length === 0 ? (
        <p className="text-sm text-[#9BA1AE]">Nothing logged for this week yet.</p>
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
                  tick={tick}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={wholePlan ? 28 : 0}
                  interval={wholePlan ? 'preserveStartEnd' : 0}
                />
                <YAxis domain={[0, ticks[ticks.length - 1]]} ticks={ticks} tick={tick} axisLine={false} tickLine={false} tickFormatter={short} width={52} />
                <Tooltip
                  content={<BarTip dataKey={dataKey} missedKey={missedKey} targetOf={targetOf} format={format} missedText={missedText} />}
                  cursor={{ fill: t.weekend }}
                />
                <Line dataKey="targetLine" type="step" stroke={t.line} strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} />
                <Bar dataKey={dataKey} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                  {rows.map((r) => (
                    <Cell key={r.date} fill={r[missedKey] ? t.missed : t.accent} fillOpacity={r.isToday ? 0.55 : 1} />
                  ))}
                  {!wholePlan && <LabelList dataKey={dataKey} position="top" formatter={(v) => (v == null ? '' : label(v))} style={barLabel} />}
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <Legend
            items={[
              { kind: 'bar', color: t.accent, label: metText },
              { kind: 'bar', color: t.missed, label: missedText },
              { kind: 'line', color: t.line, label: `Target ${format(target)}${targetChanges ? ' now' : ''}` },
            ]}
          />
        </>
      )}
    </Panel>
  )
}
