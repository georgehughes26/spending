import Card from '../Card'
import { dayMonth, weekday } from '../../lib/health/dates'
import { readableKey } from '../../lib/health/lifts'

const TYPE_NAMES = { strength_training: 'Gym', soccer: 'Football', running: 'Run', treadmill_running: 'Treadmill run', walking: 'Walk', cycling: 'Ride' }

function duration(seconds) {
  const mins = Math.round(Number(seconds) / 60)
  const rest = mins % 60
  return mins >= 60 ? `${Math.floor(mins / 60)} h${rest ? ` ${rest} min` : ''}` : `${mins} min`
}

function details(w) {
  const km = Number(w.distance_m) / 1000
  const running = w.type?.includes('running')
  const paceSec = running && km > 0.2 ? Number(w.duration_s) / km : null
  return [
    w.duration_s && duration(w.duration_s),
    km >= 0.1 && `${km.toFixed(1)} km`,
    paceSec && `${Math.floor(Math.round(paceSec) / 60)}:${String(Math.round(paceSec) % 60).padStart(2, '0')} per km`,
    w.avg_hr && `${Math.round(w.avg_hr)} bpm average`,
    w.calories && `${Math.round(w.calories)} kcal`,
  ].filter(Boolean)
}

export default function WorkoutsCard({ workouts }) {
  return (
    <Card title="Workouts" className="lg:self-start">
      {workouts.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">No workouts from Garmin for this week yet.</p>
      ) : (
        <ul className="flex max-h-96 flex-col lg:max-h-[46rem] divide-y divide-zinc-200 overflow-y-auto dark:divide-white/10">
          {workouts.map((w) => (
            <li key={w.activity_id} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 font-medium text-zinc-900 dark:text-zinc-100">{w.name || TYPE_NAMES[w.type] || readableKey(w.type ?? 'Workout')}</span>
                <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{weekday(w.date)} {dayMonth(w.date)}{w.start_time ? `, ${w.start_time}` : ''}</span>
              </div>
              <div className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">{[TYPE_NAMES[w.type] ?? readableKey(w.type ?? 'Workout'), ...details(w)].join(' · ')}</div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
