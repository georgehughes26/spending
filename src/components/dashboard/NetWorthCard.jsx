import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { axisTick, chartTheme, niceTicks } from '../health/chartTheme'
import { TooltipBox } from '../health/parts'
import { gbp, monthLong, monthShort, signedGbp } from './format'

function Tip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return <TooltipBox title={monthLong(p.month)} lines={[`Savings pots ${gbp(p.value)}`]} />
}

function Row({ label, value, minus = false }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-gh-soft">{label}</dt>
      <dd className="gh-num font-semibold text-gh-ink">{minus ? `−${gbp(value)}` : gbp(value)}</dd>
    </div>
  )
}

// Everything you have, minus what you owe. The chart is your pots month by month.
export default function NetWorthCard({ worth }) {
  const t = chartTheme
  const values = worth.history.map((h) => h.value)
  const ticks = niceTicks(Math.min(...values, 0) * 0.98, Math.max(...values, 1))
  const low = ticks.find((v, i) => ticks[i + 1] > Math.min(...values)) ?? 0
  return (
    <Card title="Net worth" className="h-full">
      <div className="gh-figure text-[52px] leading-[1.05] font-extrabold tracking-[-0.005em] text-gh-ink">{gbp(worth.total)}</div>
      <p className="mt-1.5 mb-4 text-[13px] text-gh-muted">
        {worth.change == null ? 'Your pots, Monzo account and debts.' : worth.change === 0 ? 'Pots the same as last month so far.' : `Pots ${signedGbp(worth.change)} since last month.`}
      </p>
      {worth.history.length > 1 && (
        <div className="h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={worth.history} margin={{ top: 5, right: 18, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="worthFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={t.accent} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={t.accent} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={t.grid} vertical={false} />
              <XAxis dataKey="month" tickFormatter={monthShort} tick={axisTick(t)} axisLine={false} tickLine={false} interval={0} />
              <YAxis domain={[low, ticks.at(-1)]} ticks={ticks.filter((v) => v >= low)} interval={0} tickFormatter={(v) => `£${Math.round(v / 1000)}k`} tick={axisTick(t)} axisLine={false} tickLine={false} width={48} />
              <Tooltip content={<Tip />} cursor={{ stroke: t.muted }} />
              <Area dataKey="value" type="monotone" stroke={t.accent} strokeWidth={2} fill="url(#worthFill)" dot={false} activeDot={{ r: 5, fill: t.accent, stroke: t.surface, strokeWidth: 2 }} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <dl className="mt-3 divide-y divide-gh-divider border-t border-gh-line">
        {worth.pots.map((p) => <Row key={p.label} label={p.label} value={p.value} />)}
        {worth.accounts.map((a) => <Row key={a.label} label={a.label} value={a.value} />)}
        {worth.owed.map((o) => <Row key={o.label} label={o.label} value={o.value} minus />)}
      </dl>
      {worth.accounts.length > 0 && <p className="mt-3 text-xs text-gh-faint">The chart shows your pots. Your Monzo account is in the total, but not the chart.</p>}
    </Card>
  )
}
