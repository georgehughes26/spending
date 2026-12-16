import { useEffect, useState } from 'react'
import NumberField from './NumberField'
import { formatGBP } from '../utils/format'
import { formatWeekRange } from '../utils/weeks'
import { MainButton } from './health/parts'

function emptySpending(categories) {
  return Object.fromEntries(categories.map((c) => [c, 0]))
}

// A week with sorted payments shows their total and can't be typed over:
// change the payments instead.
export default function WeekEntryRow({ weekStart, weekEnd, categories, initialSpending, fromPayments = false, onSave }) {
  const [expanded, setExpanded] = useState(false)
  const [spending, setSpending] = useState({ ...emptySpending(categories), ...initialSpending })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    setSpending({ ...emptySpending(categories), ...initialSpending })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSpending, categories])

  const total = Object.values(spending).reduce((t, v) => t + (Number(v) || 0), 0)
  const hasData = Object.values(initialSpending ?? {}).some((v) => Number(v) > 0)

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      await onSave(weekStart, weekEnd, spending)
      setExpanded(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="py-1.5">
      <button
        type="button"
        onClick={() => !fromPayments && setExpanded((v) => !v)}
        aria-expanded={fromPayments ? undefined : expanded}
        className={`-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center justify-between rounded-lg px-2 text-left text-sm transition-colors duration-150 ${fromPayments ? 'cursor-default' : 'cursor-pointer hover:bg-gh-hover'}`}
      >
        <span className="flex items-center gap-2 text-gh-soft">
          {formatWeekRange(weekStart, weekEnd)}
          {hasData && <span className="h-1.5 w-1.5 rounded-full bg-gh-accent" aria-hidden="true" />}
        </span>
        <span className="flex items-center gap-3">
          <span className="gh-num font-semibold text-gh-ink">{formatGBP(total)}</span>
          <span className={`w-24 text-right text-xs ${fromPayments ? 'text-gh-faint' : 'font-semibold text-gh-accent'}`}>{fromPayments ? 'From payments' : expanded ? 'Hide' : hasData ? 'Edit' : 'Add'}</span>
        </span>
      </button>

      {expanded && !fromPayments && (
        <div className="mt-2 mb-2 rounded-xl border border-gh-line bg-gh-inset p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {categories.map((category) => (
              <NumberField
                key={category}
                id={`week-${weekStart}-${category}`}
                label={category}
                value={spending[category] ?? 0}
                onChange={(v) => setSpending((prev) => ({ ...prev, [category]: v }))}
              />
            ))}
          </div>
          {error && <p className="mt-3 text-[13px] text-gh-red">{error}</p>}
          <MainButton onClick={handleSave} disabled={saving} className="mt-4">
            {saving ? 'Saving…' : 'Save week'}
          </MainButton>
        </div>
      )}
    </li>
  )
}
