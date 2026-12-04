import { useEffect, useState } from 'react'
import NumberField from './NumberField'
import { formatGBP } from '../utils/format'
import { formatWeekRange } from '../utils/weeks'
import { motion } from 'framer-motion'
import { tapScale } from './motion'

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
    <li className="py-3">
      <motion.button {...tapScale}
        type="button"
        onClick={() => !fromPayments && setExpanded((v) => !v)}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between text-left text-sm"
      >
        <span className="flex items-center gap-2 text-zinc-200">
          {formatWeekRange(weekStart, weekEnd)}
          {hasData && <span className="h-1.5 w-1.5 rounded-full bg-neon-green" aria-hidden="true" />}
        </span>
        <span className="flex items-center gap-3">
          <span className="font-medium text-zinc-100">{formatGBP(total)}</span>
          <span className="text-xs text-zinc-400">{fromPayments ? 'From payments' : expanded ? 'Hide' : hasData ? 'Edit' : 'Add'}</span>
        </span>
      </motion.button>

      {expanded && !fromPayments && (
        <div className="mt-3 rounded-lg border border-white/10 bg-white/5 p-4">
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
          {error && <p className="mt-3 text-sm text-neon-red">{error}</p>}
          <motion.button {...tapScale}
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="mt-4 min-h-11 cursor-pointer rounded-lg bg-neon-green px-4 py-2 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-neon-green/85 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save week'}
          </motion.button>
        </div>
      )}
    </li>
  )
}
