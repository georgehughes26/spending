import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Card from '../Card'
import { useAuth } from '../../context/AuthContext'
import { dayMonth, longDay, weekday } from '../../lib/health/dates'
import { axisTick, chartTheme, niceTicks } from './chartTheme'
import { Legend, Note, TooltipBox } from './parts'

function RecoveryTip({ active, payload, dataKey, unit }) {
  const p = payload?.[0]?.payload
  if (!active || !p || p[dataKey] == null) return null
  return (
    <TooltipBox
      title={longDay(p.date)}
      lines={[
        `${p[dataKey]}${unit}`,
        dataKey === 'sleep' && p.sleepHours != null && `${p.sleepHours.toFixed(1)} hours asleep`,
        p.nightOut && 'After a night out',
      ]}
    />
  )
}

function Dot({ cx, cy, payload, value, t, r = 4 }) {
  if (value == null || cx == null || cy == null) return null
  return <circle cx={cx} cy={cy} r={r} fill={payload.nightOut ? t.missed : t.accent} stroke={t.surface} strokeWidth={2} />
}

function Mini({ label, unit, rows, dataKey, t, wholePlan }) {
  const logged = rows.filter((r) => r[dataKey] != null)
  const latest = logged[logged.length - 1]
  const values = logged.map((r) => r[dataKey])
  const ticks = logged.length ? niceTicks(Math.min(...values) - 2, Math.max(...values) + 2, 3) : [0, 1]
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-zinc-600 dark:text-zinc-400">{label}</span>
        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{latest ? `${latest[dataKey]}${unit}` : '—'}</span>
      </div>
      {logged.length === 0 ? (
        <p className="py-8 text-sm text-zinc-500 dark:text-zinc-400">No nights recorded.</p>
      ) : (
        <div className="mt-2 h-36 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 10, bottom: 0, left: -26 }}>
              <CartesianGrid stroke={t.grid} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(d) => (wholePlan ? dayMonth(d) : weekday(d).slice(0, 2))}
                tick={axisTick(t)}
                axisLine={false}
                tickLine={false}
                minTickGap={wholePlan ? 24 : 0}
                interval={wholePlan ? 'preserveStartEnd' : 0}
                padding={{ left: 8, right: 8 }}
              />
              <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tick={axisTick(t)} axisLine={false} tickLine={false} />
              <Tooltip content={<RecoveryTip dataKey={dataKey} unit={unit} />} cursor={{ stroke: t.muted }} />
              <Line dataKey={dataKey} stroke={t.muted} strokeWidth={2} isAnimationActive={false} dot={<Dot t={t} />} activeDot={<Dot t={t} r={6} />} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

export default function RecoveryCard({ rows, wholePlan, onNightOut }) {
  const { theme } = useAuth()
  const t = chartTheme(theme)
  const [error, setError] = useState(null)

  const toggle = async (row) => {
    setError(null)
    try {
      await onNightOut(row.date, !row.nightOut)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Card title="Sleep and recovery">
      <Note>From Garmin.</Note>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        <Mini label="Sleep score" unit="" rows={rows} dataKey="sleep" t={t} wholePlan={wholePlan} />
        <Mini label="Resting heart rate" unit=" bpm" rows={rows} dataKey="rhr" t={t} wholePlan={wholePlan} />
        <Mini label="Overnight HRV" unit=" ms" rows={rows} dataKey="hrv" t={t} wholePlan={wholePlan} />
      </div>
      <Legend items={[{ kind: 'dot', color: t.accent, label: 'Normal night' }, { kind: 'dot', color: t.missed, label: 'After a night out' }]} />
      {!wholePlan && (
        <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-white/10">
          <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">Tap the morning after a night out</p>
          <div className="grid grid-cols-7 gap-1.5 sm:flex">
            {rows.map((r) => (
              <button
                key={r.date}
                type="button"
                disabled={r.future}
                aria-pressed={r.nightOut}
                aria-label={`${longDay(r.date)}: after a night out`}
                onClick={() => toggle(r)}
                className={`min-h-11 cursor-pointer rounded-lg border text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 ${
                  r.nightOut
                    ? 'border-amber-600 bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
                    : 'border-zinc-300 text-zinc-600 dark:border-white/15 dark:text-zinc-300'
                }`}
              >
                {weekday(r.date)}
              </button>
            ))}
          </div>
          {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
    </Card>
  )
}
