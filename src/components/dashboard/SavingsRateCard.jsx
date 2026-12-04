import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { axisTick, chartTheme } from '../health/chartTheme'
import { Legend, Note, Strong, TooltipBox } from '../health/parts'
import { gbp, monthLong, monthShort } from './format'

function Tip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return <TooltipBox title={monthLong(p.month)} lines={[`Kept ${p.rate}% of your pay`, `${gbp(p.saved)} of ${gbp(p.income)}`]} />
}

// How much of each month's pay you kept, finished months only.
export default function SavingsRateCard({ rates }) {
  const t = chartTheme
  const avg = rates.length ? Math.round(rates.reduce((s, r) => s + r.rate, 0) / rates.length) : null
  const best = rates.reduce((b, r) => (!b || r.rate > b.rate ? r : b), null)
  return (
    <Card title="Savings rate" className="h-full">
      {rates.length === 0 ? (
        <Note>Shows once a month has its pay and spending in.</Note>
      ) : (
        <>
          <Note>
            You keep about <Strong>{avg}%</Strong> of your pay. Best: {monthShort(best.month)}, {best.rate}%.
          </Note>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rates} margin={{ top: 10, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={t.grid} vertical={false} />
                <XAxis dataKey="month" tickFormatter={monthShort} tick={axisTick(t)} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tick={axisTick(t)} axisLine={false} tickLine={false} width={44} />
                <Tooltip content={<Tip />} cursor={{ fill: t.weekend }} />
                <ReferenceLine y={avg} stroke={t.ink} strokeDasharray="4 4" />
                <Bar dataKey="rate" fill={t.accent} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[{ kind: 'bar', color: t.accent, label: 'Kept that month' }, { kind: 'line', color: t.ink, label: `Average, ${avg}%` }]} />
        </>
      )}
    </Card>
  )
}
