import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from './Card'
import { formatGBP } from '../utils/format'
import { motion } from 'framer-motion'
import { tapScale } from './motion'
import { GREEN, RED } from '../utils/colors'

const GRANULARITIES = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
]

function BarValueLabel({ x, y, width, height, value }) {
  const positive = value >= 0
  const fill = positive ? GREEN : RED
  const label = formatGBP(value, { pence: true, showSign: true })
  // Recharts gives negative bars a negative height, with y as the *bottom*
  // edge (farthest from zero) rather than the top -- min/max sorts that out
  // so positive bars label above their top and negative bars label below
  // their bottom, regardless of which edge y actually points at.
  const top = Math.min(y, y + height)
  const bottom = Math.max(y, y + height)
  const labelY = positive ? top - 8 : bottom + 14
  return (
    <text x={x + width / 2} y={labelY} textAnchor="middle" fontSize={12} fontWeight={600} fill={fill}>
      {label}
    </text>
  )
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload
  const rows = [
    { label: 'Sales', value: point.totalSales, tone: 'text-zinc-100' },
    { label: 'Costs', value: point.totalCost, tone: 'text-zinc-100' },
    {
      label: 'Gross Profit',
      value: point.grossProfit,
      tone: point.grossProfit >= 0 ? 'text-neon-green' : 'text-neon-red',
      showSign: true,
    },
  ]
  return (
    <div className="rounded-lg border border-[var(--border-dark)] bg-[var(--surface-dark)] px-3 py-2 text-xs shadow-sm">
      <div className="mb-1 font-medium text-zinc-100">{point.label}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 text-zinc-400">
          <span>{r.label}</span>
          <span className={r.tone}>{formatGBP(r.value, { pence: true, showSign: r.showSign })}</span>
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
  const axisColor = '#a1a1aa'
  const gridColor = 'rgba(255,255,255,0.08)'
  const profitPositiveColor = GREEN
  const profitNegativeColor = RED
  const yDomain = profitDomain(data)

  return (
    <Card title="Performance Over Time">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400">A sale's cost and revenue land together once it's completed.</p>
        <div className="flex gap-2">
          {GRANULARITIES.map((g) => (
            <motion.button {...tapScale}
              key={g.value}
              type="button"
              onClick={() => onGranularityChange(g.value)}
              className={`min-h-11 cursor-pointer rounded-lg border px-3 text-sm font-medium transition-colors duration-150 ${
                granularity === g.value
                  ? 'border-neon-green bg-neon-green text-zinc-950'
                  : 'border-white/15 text-zinc-400 hover:text-neon-green'
              }`}
            >
              {g.label}
            </motion.button>
          ))}
        </div>
      </div>

      {data.length === 0 ? (
        <p className="text-sm text-zinc-400">No stock activity in this view yet.</p>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 24, right: 8, bottom: 16, left: 8 }}>
              <CartesianGrid stroke={gridColor} vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12, fontWeight: 500, fill: axisColor }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis hide domain={yDomain} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
              <Bar dataKey="grossProfit" name="Gross Profit" radius={[8, 8, 8, 8]} maxBarSize={data.length <= 4 ? 88 : 56}>
                {data.map((d) => (
                  <Cell key={d.key} fill={d.grossProfit >= 0 ? profitPositiveColor : profitNegativeColor} />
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
