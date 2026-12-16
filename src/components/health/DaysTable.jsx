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
    <details className="group min-w-0 rounded-2xl border border-[#1E2129] bg-[#111318]">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 px-5 text-sm font-semibold text-[#8EA2FF] sm:px-6 [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 transition-transform duration-150 group-open:rotate-90" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Show these numbers as a table
      </summary>
      <div className="overflow-x-auto border-t border-[#1A1D24] px-5 pb-3 sm:px-6">
        <table className="w-full min-w-[960px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-[#1A1D24] text-left text-xs text-[#6E7584]">
              <th className="py-2.5 pr-3 font-semibold">Day</th>
              {COLUMNS.map(([label]) => <th key={label} className="px-2 py-2.5 text-right font-semibold">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.filter((r) => !r.future).map((r) => (
              <tr key={r.date} className="border-b border-[#1A1D24] last:border-0">
                <td className="py-2.5 pr-3 font-medium whitespace-nowrap">{weekday(r.date)} {dayMonth(r.date)}</td>
                {COLUMNS.map(([label, key, format]) => (
                  <td key={label} className={`gh-num px-2 py-2.5 text-right ${r[key] == null ? 'text-[#6E7584]' : 'text-[#C9CEDA]'}`}>
                    {r[key] == null ? '—' : format(r[key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
