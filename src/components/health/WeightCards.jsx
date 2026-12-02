import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { useAuth } from '../../context/AuthContext'
import { dayMonth, longDay, weekday } from '../../lib/health/dates'
import { axisTick, chartTheme, niceTicks } from './chartTheme'
import { Legend, Note, TooltipBox } from './parts'

const kg = (n) => `${n.toFixed(1)} kg`

function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-white/80">{label}</div>
      <div className="text-lg font-semibold text-white">{value}</div>
      {note && <div className="text-xs text-white/80">{note}</div>}
    </div>
  )
}

export function WeightHero({ summary, settings, waist }) {
  const { average, lost, toGo, change, pace, latest, soonest, latestArrival } = summary
  const planText = `${Number(settings.pace_min)} to ${Number(settings.pace_max)} kg a week`
  return (
    <Card
      title="Weight"
      className="!border-0 bg-gradient-to-br from-pink-600 to-rose-600 dark:from-emerald-600 dark:to-teal-700 !shadow-[0_16px_40px_-12px_rgba(219,39,119,0.45)] dark:!shadow-[0_16px_40px_-12px_rgba(16,185,129,0.35)]"
      titleClassName="!text-pink-100 dark:!text-emerald-50"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-white/80">7-day average</div>
          <div className="text-5xl font-bold tracking-tight text-white">{kg(average)}</div>
          <div className="mt-1 text-sm text-white/90">
            {lost >= 0 ? 'Down' : 'Up'} {kg(Math.abs(lost))} since {dayMonth(settings.start_date)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <Figure label="Last weigh-in" value={kg(latest.kg)} note={dayMonth(latest.date)} />
          <Figure
            label={`To ${Number(settings.goal_weight)} kg`}
            value={toGo > 0 ? `${kg(toGo)} to go` : 'Done'}
            note={toGo > 0 ? `${dayMonth(soonest)} to ${dayMonth(latestArrival)} on plan` : null}
          />
          <Figure
            label="Pace, last 4 weeks"
            value={change == null ? '—' : `${change <= 0 ? '−' : '+'}${Math.abs(change).toFixed(1)} kg a week`}
            note={pace.key === 'off' ? `Time off until ${dayMonth(settings.time_off_end)}` : pace.key === 'unknown' ? pace.label : `${pace.label} (${planText})`}
          />
          <Figure label="Waist" value={waist ? `${Number(waist.waist_cm)} cm` : '—'} note={waist ? dayMonth(waist.date) : 'Not measured yet'} />
        </div>
      </div>
    </Card>
  )
}

function WeightTooltip({ active, payload }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <TooltipBox
      title={longDay(p.date)}
      lines={[
        p.weight != null && `Weigh-in ${kg(p.weight)}`,
        p.average != null && `7-day average ${kg(p.average)}`,
        p.plan && `Plan ${p.plan[0].toFixed(1)} to ${kg(p.plan[1])}`,
        p.note,
      ]}
    />
  )
}

export function WeightChart({ series, settings, wholePlan }) {
  const { theme } = useAuth()
  const t = chartTheme(theme)
  const hasData = series.some((p) => p.weight != null || p.average != null)
  const values = series.flatMap((p) => [p.weight, p.average, ...(p.plan ?? [])]).filter((v) => v != null)
  const ticks = hasData ? niceTicks(Math.min(...values) - 0.1, Math.max(...values) + 0.1) : [0, 1]
  const domain = [ticks[0], ticks[ticks.length - 1]]
  const goal = Number(settings.goal_weight)

  return (
    <Card title="Weight against plan">
      <Note>Dots are weigh-ins. The shaded path is where losing {Number(settings.pace_min)} to {Number(settings.pace_max)} kg a week would take you.</Note>
      {!hasData ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No weigh-ins for this week yet.</p>
      ) : (
        <>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 10, right: 14, bottom: 0, left: -14 }}>
                <CartesianGrid stroke={t.grid} vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => (wholePlan ? dayMonth(d) : weekday(d))}
                  tick={axisTick(t)}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={wholePlan ? 28 : 0}
                  interval={wholePlan ? 'preserveStartEnd' : 0}
                  padding={{ left: 14, right: 14 }}
                />
                <YAxis domain={domain} ticks={ticks} tick={axisTick(t)} axisLine={false} tickLine={false} />
                <Tooltip content={<WeightTooltip />} cursor={{ stroke: t.muted }} />
                {goal >= domain[0] && <ReferenceLine y={goal} stroke={t.axis} label={{ value: `Goal ${goal} kg`, position: 'insideBottomRight', fontSize: 12, fill: t.axis }} />}
                <Area dataKey="plan" stroke="none" fill={t.axis} fillOpacity={0.18} isAnimationActive={false} activeDot={false} />
                <Line dataKey="average" stroke={t.accent} strokeWidth={2} dot={false} connectNulls isAnimationActive={false} activeDot={{ r: 4, fill: t.accent }} />
                <Line dataKey="weight" stroke="none" isAnimationActive={false} dot={{ r: 4, fill: t.ink, stroke: t.surface, strokeWidth: 2 }} activeDot={{ r: 6, fill: t.ink, stroke: t.surface, strokeWidth: 2 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[{ kind: 'dot', color: t.ink, label: 'Weigh-in' }, { kind: 'line', color: t.accent, label: '7-day average' }, { kind: 'band', color: t.axis, label: 'Plan' }]} />
        </>
      )}
    </Card>
  )
}
