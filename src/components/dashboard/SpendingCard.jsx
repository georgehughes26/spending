import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { axisTick, chartTheme, niceTicks } from '../health/chartTheme'
import { Legend, Note, Strong, TooltipBox } from '../health/parts'
import { gbp, monthLong, monthShort } from './format'

function Tip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <TooltipBox
      title={`${monthLong(p.month)}${p.current ? ', so far' : ''}`}
      lines={[`Spent ${gbp(p.spent)}${p.share != null ? `, ${p.share}% of your pay` : ''}`, `Fixed costs ${gbp(p.fixed)} · Everything else ${gbp(p.other)}`, p.top && 'Your most expensive month']}
    />
  )
}

// Each month's total spending, fixed costs included, to spot the expensive ones.
export default function SpendingCard({ spending }) {
  const t = chartTheme
  const { rows, average, top } = spending
  const ticks = niceTicks(0, Math.max(1, ...rows.map((r) => r.spent)))
  return (
    <Card title="Spending" className="h-full">
      {rows.length === 0 ? (
        <Note>Shows once a month has spending in.</Note>
      ) : (
        <>
          <Note>
            {average == null
              ? 'Each month’s spending, fixed costs included.'
              : <>You spend about <Strong>{gbp(average)}</Strong> a month, fixed costs included.{top && <> Most expensive: {monthShort(top.month)}, {gbp(top.spent)}.</>}</>}
          </Note>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 10, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={t.grid} vertical={false} />
                <XAxis dataKey="month" tickFormatter={monthShort} tick={axisTick(t)} axisLine={false} tickLine={false} />
                <YAxis domain={[0, ticks.at(-1)]} ticks={ticks} interval={0} tickFormatter={gbp} tick={axisTick(t)} axisLine={false} tickLine={false} width={54} />
                <Tooltip content={<Tip />} cursor={{ fill: t.weekend }} />
                {average != null && <ReferenceLine y={average} stroke={t.ink} strokeDasharray="4 4" />}
                <Bar dataKey="spent" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
                  {rows.map((r) => <Cell key={r.month} fill={r.top ? t.missed : t.muted} fillOpacity={r.current ? 0.45 : 1} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[
            { kind: 'bar', color: t.muted, label: 'Spent' },
            ...(top ? [{ kind: 'bar', color: t.missed, label: 'Most expensive' }] : []),
            ...(average != null ? [{ kind: 'line', color: t.ink, label: `Average, ${gbp(average)}` }] : []),
          ]} />
          {rows.at(-1)?.current && <p className="mt-1 text-xs text-zinc-400">This month&apos;s bar is lighter: it&apos;s not over yet.</p>}
        </>
      )}
    </Card>
  )
}
