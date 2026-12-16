import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from './Card'
import { formatGBP } from '../utils/format'
import { Segmented } from './greyhounds/ui'
import { chartTheme as t, tick } from './health/chartTheme'

const GRANULARITIES = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
]

function BarValueLabel({ x, y, width, height, value }) {
  const positive = value >= 0
  const label = formatGBP(value, { pence: true, showSign: true })
  // Recharts gives negative bars a negative height, with y as the *bottom*
  // edge (farthest from zero) rather than the top -- min/max sorts that out
  // so positive bars label above their top and negative bars label below
  // their bottom, regardless of which edge y actually points at.
  const top = Math.min(y, y + height)
  const bottom = Math.max(y, y + height)
  const labelY = positive ? top - 8 : bottom + 14
  return (
    <text x={x + width / 2} y={labelY} textAnchor="middle" fontSize={11} fontWeight={600} fontFamily="'JetBrains Mono', ui-monospace, monospace" fill={positive ? t.ink : t.missed}>
      {label}
    </text>
  )
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload
  const rows = [
    { label: 'Sales', value: point.totalSales, tone: 'text-gh-ink' },
    { label: 'Costs', value: point.totalCost, tone: 'text-gh-ink' },
    {
      label: 'Gross Profit',
      value: point.grossProfit,
      tone: point.grossProfit >= 0 ? 'text-gh-green' : 'text-gh-red',
      showSign: true,
    },
  ]
  return (
    <div className="rounded-[10px] border border-gh-edge bg-gh-inset px-3 py-2 text-xs shadow-[0_12px_32px_-12px_rgb(0_0_0/0.8)]">
      <div className="mb-1 font-semibold text-gh-ink">{point.label}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 text-gh-muted">
          <span>{r.label}</span>
          <span className={`gh-num ${r.tone}`}>{formatGBP(r.value, { pence: true, showSign: r.showSign })}</span>
        </div>
      ))}
    </div>
  )
}

// A lone small loss next to a big win would otherwise get squeezed into a
// sliver right at the zero line -- its value label (drawn below the bar)
// would then collide with the week/month labels underneath the chart. The
// negative side of the domain is floored to a fixed share of the positive
// side so a negative bar always has real height to draw its label under,
// regardless of how it compares to the other bars.
function profitDomain(data) {
  const profits = data.map((d) => d.grossProfit)
  const maxProfit = Math.max(0, ...profits)
  const minProfit = Math.min(0, ...profits)
  const domainMax = maxProfit > 0 ? maxProfit * 1.15 : 1
  const domainMin = minProfit < 0 ? -Math.max(Math.abs(minProfit) * 1.3, domainMax * 0.2) : 0
  return [domainMin, domainMax]
}

export default function ResaleTimeSeriesChart({ data, granularity, onGranularityChange }) {
  const yDomain = profitDomain(data)

  return (
    <Card title="Performance Over Time">
      <div className="-mt-2.5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-gh-muted">A sale's cost and revenue land together once it's completed.</p>
        <Segmented small label="Show by" items={GRANULARITIES} value={granularity} onChange={onGranularityChange} />
      </div>

      {data.length === 0 ? (
        <p className="text-sm text-gh-muted">No stock activity in this view yet.</p>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 24, right: 8, bottom: 16, left: 8 }}>
              <CartesianGrid stroke={t.grid} vertical={false} />
              <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis hide domain={yDomain} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: t.weekend }} />
              <Bar dataKey="grossProfit" name="Gross Profit" radius={[4, 4, 4, 4]} maxBarSize={data.length <= 4 ? 88 : 56} isAnimationActive={false}>
                {data.map((d) => (
                  <Cell key={d.key} fill={d.grossProfit >= 0 ? t.accent : t.missed} />
                ))}
                <LabelList dataKey="grossProfit" content={(props) => <BarValueLabel {...props} />} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}
