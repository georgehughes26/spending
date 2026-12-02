import { dayMonth, weekday } from '../../lib/health/dates'

const COLUMNS = [
  ['Weight', 'weight', (v) => v.toFixed(1)], ['Calories', 'kcal', (v) => v.toLocaleString('en-GB')], ['Protein', 'protein', String],
  ['Water', 'water', (v) => `${(v / 1000).toFixed(1)} L`], ['Steps', 'steps', (v) => v.toLocaleString('en-GB')], ['Sleep', 'sleep', String],
  ['Hours', 'sleepHours', (v) => v.toFixed(1)], ['Deep', 'sleepDeep', (v) => v.toFixed(1)], ['REM', 'sleepRem', (v) => v.toFixed(1)],
  ['Heart rate', 'rhr', String], ['HRV', 'hrv', String], ['Battery', 'battery', String], ['Stress', 'stress', String],
  ['Burned', 'burned', (v) => Math.round(v).toLocaleString('en-GB')], ['Active min', 'intensity', String],
]

// Every number behind the charts, for reading rather than hovering.
export default function DaysTable({ rows }) {
  return (
    <details className="rounded-2xl border border-pink-200 bg-white p-5 dark:border-[var(--border-dark)] dark:bg-[var(--surface-dark)]">
      <summary className="cursor-pointer text-sm font-medium text-pink-700 dark:text-emerald-400">Show these numbers as a table</summary>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-sm tabular-nums">
          <thead>
            <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
              <th className="py-2 pr-3 font-medium">Day</th>
              {COLUMNS.map(([label]) => <th key={label} className="px-2 py-2 text-right font-medium">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.filter((r) => !r.future).map((r) => (
              <tr key={r.date} className="border-b border-zinc-100 text-zinc-700 last:border-0 dark:border-white/5 dark:text-zinc-300">
                <td className="py-2 pr-3 whitespace-nowrap">{weekday(r.date)} {dayMonth(r.date)}</td>
                {COLUMNS.map(([label, key, format]) => <td key={label} className="px-2 py-2 text-right">{r[key] == null ? '—' : format(r[key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
