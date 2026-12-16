import { useState } from 'react'
import Card from '../Card'
import { Note, Strong } from '../health/parts'
import { gbp, monthLong, monthShort } from './format'

// One small bar chart per category: the last 6 months, this month in the accent colour.
// Hover over a bar, or tap it, to see that month's total. Phones send a
// fake "pointer left" after a tap, so only a real mouse leaving hides it.
function MiniBars({ months, name }) {
  const [shown, setShown] = useState(null)
  const top = Math.max(1, ...months.map((m) => m.value))
  const active = shown == null ? null : months[shown]
  return (
    <div className="relative w-fit" onPointerLeave={(e) => e.pointerType === 'mouse' && setShown(null)}>
      {active && (
        <div className="pointer-events-none absolute bottom-full left-0 z-10 mb-1.5 whitespace-nowrap rounded-[10px] border border-gh-edge bg-gh-inset px-2.5 py-1.5 text-xs shadow-[0_12px_32px_-12px_rgb(0_0_0/0.8)] sm:left-auto sm:right-0" role="status">
          <span className="font-semibold text-gh-ink">{monthLong(active.month)}</span>
          <span className="gh-num text-gh-soft">: {gbp(active.value)}{active.current ? ' so far' : ''}</span>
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
            className="flex h-full w-4 cursor-pointer flex-col items-center justify-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-gh-accent sm:w-5"
          >
            <span
              className={`block w-full rounded-t-[3px] ${m.current ? 'bg-gh-accent' : i === shown ? 'bg-gh-muted' : 'bg-[#5B6275]'}`}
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
      <div className="mb-1 hidden grid-cols-[1fr_auto_auto] gap-x-6 border-b border-gh-divider pb-2 text-xs font-semibold tracking-[0.08em] text-gh-faint uppercase sm:grid">
        <span>Category</span>
        <span className="w-44 text-right whitespace-nowrap">This month · average</span>
        <span className="w-[136px]">{trends.months.length} months to now</span>
      </div>
      <ul className="divide-y divide-gh-divider">
        {trends.rows.map((r) => {
          const over = r.average != null && r.now > r.average
          return (
            <li key={r.name} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-2.5 text-sm sm:grid-cols-[1fr_auto_auto] sm:gap-x-6">
              <span className="font-medium text-gh-ink">{r.name}</span>
              <span className="gh-num text-right sm:w-44">
                <span className={over ? 'font-semibold text-gh-red' : 'font-semibold text-gh-ink'}>{gbp(r.now)}</span>
                <span className="text-gh-faint"> · {r.average == null ? '—' : gbp(r.average)}</span>
                {over && <span className="block font-sans text-xs text-gh-red">Over average already</span>}
              </span>
              <div className="col-span-2 sm:col-span-1">
                <MiniBars months={r.months} name={r.name} />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-xs text-gh-faint">Bars: {trends.months.map((m) => monthShort(m)).join(', ')}. This month is the blue bar. Hover over or tap a bar to see its total.</p>
    </Card>
  )
}
