import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Panel } from '../greyhounds/ui'
import { dayMonth, longDay, weekday } from '../../lib/health/dates'
import { healthTheme as T, niceTicks, tick } from './chartTheme'
import { Legend, TooltipBox } from './parts'
import { Note, Title } from './look'

const kg = (n) => `${n.toFixed(1)} kg`

function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gh-muted">{label}</dt>
      <dd className="gh-num mt-1 text-base font-semibold sm:text-xl">{value}</dd>
      {note && <dd className="mt-0.5 text-xs leading-snug text-gh-faint">{note}</dd>}
    </div>
  )
}

// The 7-day average, big, and how it's going against the plan.
function Headline({ summary, settings, waist }) {
  if (!summary) return <p className="mt-5 text-sm text-gh-muted">No weigh-ins yet.</p>
  const { average, lost, toGo, change, pace, latest, soonest, latestArrival } = summary
  const planText = `${Number(settings.pace_min)} to ${Number(settings.pace_max)} kg a week`
  return (
    <div className="mt-5">
      <div className="text-[13px] text-gh-muted">7-day average</div>
      <div className="gh-figure mt-1.5 text-[58px] leading-[1.05] font-extrabold tracking-[-0.005em] sm:text-[72px]">{kg(average)}</div>
      <div className="mt-1.5 text-[13px] text-gh-soft">
        {lost >= 0 ? 'Down' : 'Up'} <span className="gh-num">{kg(Math.abs(lost))}</span> since {dayMonth(settings.start_date)}
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-8">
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
      </dl>
    </div>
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

// The chosen week (or the whole plan) against the plan's path. It fills the height left in the panel.
function WeightChart({ series, settings, wholePlan }) {
  const hasData = series.some((p) => p.weight != null || p.average != null)
  const values = series.flatMap((p) => [p.weight, p.average, ...(p.plan ?? [])]).filter((v) => v != null)
  const ticks = hasData ? niceTicks(Math.min(...values) - 0.1, Math.max(...values) + 0.1) : [0, 1]
  const domain = [ticks[0], ticks[ticks.length - 1]]
  const goal = Number(settings.goal_weight)

  return (
    <div className="mt-6 flex flex-1 flex-col border-t border-gh-divider pt-5">
      <h3 className="text-[15px] font-semibold">Weight against plan</h3>
      <Note>Dots are weigh-ins. The shaded path is where losing {Number(settings.pace_min)} to {Number(settings.pace_max)} kg a week would take you.</Note>
      {!hasData ? (
        <p className="text-sm text-gh-muted">No weigh-ins for this week yet.</p>
      ) : (
        <>
          <div className="relative min-h-64 flex-1">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 10, right: 14, bottom: 0, left: -14 }}>
                  <CartesianGrid stroke={T.grid} vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d) => (wholePlan ? dayMonth(d) : weekday(d))}
                    tick={tick}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={wholePlan ? 28 : 0}
                    interval={wholePlan ? 'preserveStartEnd' : 0}
                    padding={{ left: 14, right: 14 }}
                  />
                  <YAxis domain={domain} ticks={ticks} tick={tick} axisLine={false} tickLine={false} />
                  <Tooltip content={<WeightTooltip />} cursor={{ stroke: T.muted }} />
                  {goal >= domain[0] && (
                    <ReferenceLine
                      y={goal}
                      stroke={T.line}
                      strokeDasharray="4 4"
                      label={{ value: `Goal ${goal} kg`, position: 'insideBottomRight', fontSize: 12, fill: T.line }}
                    />
                  )}
                  <Area dataKey="plan" stroke="none" fill={T.line} fillOpacity={0.14} isAnimationActive={false} activeDot={false} />
                  <Line dataKey="average" stroke={T.accent} strokeWidth={2.5} dot={false} connectNulls isAnimationActive={false} activeDot={{ r: 4, fill: T.accent, stroke: T.surface, strokeWidth: 2 }} />
                  <Line
                    dataKey="weight"
                    stroke="none"
                    isAnimationActive={false}
                    dot={{ r: 4, fill: T.ink, stroke: T.surface, strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: T.ink, stroke: T.surface, strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
          <Legend items={[{ kind: 'dot', color: T.ink, label: 'Weigh-in' }, { kind: 'line', color: T.accent, label: '7-day average' }, { kind: 'band', color: T.line, label: 'Plan' }]} />
        </>
      )}
    </div>
  )
}

// The page's headline: the 7-day average and its figures, then the chosen week against the plan.
export default function WeightPanel({ summary, settings, waist, series, wholePlan }) {
  return (
    <Panel className="flex flex-[999_1_640px] flex-col p-5 sm:p-6">
      <Title>Weight</Title>
      <Headline summary={summary} settings={settings} waist={waist} />
      <WeightChart series={series} settings={settings} wholePlan={wholePlan} />
    </Panel>
  )
}
