import { useState } from 'react'
import Card from '../Card'
import { Note, Strong } from '../health/parts'
import { gbp, monthLong, monthShort } from './format'

// One small bar chart per category: the last 6 months, this month in green.
// Hover over a bar, or tap it, to see that month's total. Phones send a
// fake "pointer left" after a tap, so only a real mouse leaving hides it.
function MiniBars({ months, name }) {
  const [shown, setShown] = useState(null)
  const top = Math.max(1, ...months.map((m) => m.value))
  const active = shown == null ? null : months[shown]
  return (
    <div className="relative w-fit" onPointerLeave={(e) => e.pointerType === 'mouse' && setShown(null)}>
      {active && (
        <div className="pointer-events-none absolute bottom-full left-0 z-10 mb-1.5 whitespace-nowrap rounded-lg border border-[var(--border-dark)] bg-[var(--surface-dark)] px-2.5 py-1.5 text-xs shadow-sm sm:left-auto sm:right-0" role="status">
          <span className="font-medium text-zinc-100">{monthLong(active.month)}</span>
          <span className="text-zinc-300">: {gbp(active.value)}{active.current ? ' so far' : ''}</span>
        </div>
      )}
      <div className="flex h-10 items-end gap-1">
        {months.map((m, i) => (
          <button
            key={m.month}
            type="button"
            aria-label={`${name}, ${monthLong(m.month)}: ${gbp(m.value)}`}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setShown(i)}
            onFocus={() => setShown(i)}
            onBlur={() => setShown(null)}
            onClick={() => setShown(i)}
            className="flex h-full w-4 cursor-pointer flex-col items-center justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-neon-green sm:w-5"
          >
            <span
              className={`block w-full rounded-t-[3px] ${m.current ? 'bg-neon-green' : i === shown ? 'bg-zinc-300' : 'bg-zinc-500'}`}
              style={{ height: `${Math.max(m.value > 0 ? 3 : 0, (m.value / top) * 100)}%` }}
            />
          </button>
        ))}
      </div>
    </div>
  )
}

export default function CategoryTrendsCard({ trends }) {
  const [first] = trends.rows
  const share = first?.average != null && trends.allAverage ? Math.round((first.average / trends.allAverage) * 100) : null
  return (
    <Card title="Category trends" className="h-full">
      <Note>
        {first && share != null
          ? <><Strong>{first.name}</Strong> is your biggest spend: {gbp(first.average)} a month on average, {share}% of everything that isn't a fixed cost.</>
          : 'Each category month by month. Not counting fixed costs.'}
      </Note>
      <div className="mb-2 hidden grid-cols-[1fr_auto_auto] gap-x-6 text-xs text-zinc-400 sm:grid">
        <span>Category</span>
        <span className="w-36 text-right">This month · average</span>
        <span className="w-[136px]">{trends.months.length} months to now</span>
      </div>
      <ul className="divide-y divide-white/10">
        {trends.rows.map((r) => {
          const over = r.average != null && r.now > r.average
          return (
            <li key={r.name} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-2.5 text-sm sm:grid-cols-[1fr_auto_auto] sm:gap-x-6">
              <span className="font-medium text-zinc-100">{r.name}</span>
              <span className="text-right tabular-nums sm:w-36">
                <span className={over ? 'font-semibold text-neon-red' : 'font-semibold text-zinc-100'}>{gbp(r.now)}</span>
                <span className="text-zinc-400"> · {r.average == null ? '—' : gbp(r.average)}</span>
                {over && <span className="block text-xs text-neon-red">Over average already</span>}
              </span>
              <div className="col-span-2 sm:col-span-1">
                <MiniBars months={r.months} name={r.name} />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-xs text-zinc-400">Bars: {trends.months.map((m) => monthShort(m)).join(', ')}. This month is green. Hover over or tap a bar to see its total.</p>
    </Card>
  )
}
