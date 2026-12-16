import { useState } from 'react'
import { formatGBP, formatMonthYear } from '../utils/format'
import { GhostButton, inputClass, MainButton } from './health/parts'

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] text-gh-muted">{label}</span>
      {children}
    </label>
  )
}

// An input with a £ in front or a % after, in the same box as the other fields.
function Boxed({ prefix, suffix, children }) {
  return (
    <div className="flex min-h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
      {prefix && <span className="gh-num text-gh-muted">{prefix}</span>}
      {children}
      {suffix && <span className="gh-num text-gh-muted">{suffix}</span>}
    </div>
  )
}

export default function PotRow({ pot, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(pot.name)
  const [percentage, setPercentage] = useState(Math.round(pot.percentage * 100))
  const [startingBalance, setStartingBalance] = useState(pot.starting_balance)
  const [target, setTarget] = useState(pot.target ?? '')
  const [targetDate, setTargetDate] = useState(pot.target_date ?? '')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      await onUpdate(pot.id, {
        name,
        percentage: (Number(percentage) || 0) / 100,
        startingBalance: Number(startingBalance) || 0,
        target: target === '' ? null : Number(target),
        targetDate: targetDate || null,
      })
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <li className="py-3">
        <input type="text" aria-label="Pot name" value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} mb-3`} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="% of leftover">
            <Boxed suffix="%">
              <input type="number" min="0" max="100" value={percentage} onChange={(e) => setPercentage(e.target.value)} className="gh-num w-full min-w-0 bg-transparent text-gh-ink outline-none" />
            </Boxed>
          </Field>
          <Field label="Starting balance">
            <Boxed prefix="£">
              <input type="number" min="0" step="0.01" value={startingBalance} onChange={(e) => setStartingBalance(e.target.value)} className="gh-num w-full min-w-0 bg-transparent px-1 text-gh-ink outline-none" />
            </Boxed>
          </Field>
          <Field label="Target (optional)">
            <Boxed prefix="£">
              <input type="number" min="0" step="0.01" value={target} onChange={(e) => setTarget(e.target.value)} className="gh-num w-full min-w-0 bg-transparent px-1 text-gh-ink outline-none" />
            </Boxed>
          </Field>
          <Field label="Target date (optional)">
            <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className={`${inputClass} gh-num`} />
          </Field>
        </div>
        <div className="mt-4 flex items-center gap-2.5">
          <MainButton onClick={handleSave} disabled={saving}>Save</MainButton>
          <GhostButton onClick={() => setEditing(false)}>Cancel</GhostButton>
        </div>
      </li>
    )
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 text-sm">
      <div className="min-w-0">
        <span className="font-semibold text-gh-ink">{pot.name}</span>{' '}
        <span className="gh-num text-xs text-gh-faint">({Math.round(pot.percentage * 100)}%)</span>
        <div className="mt-0.5 text-xs text-gh-muted">
          <span className="gh-num">{formatGBP(pot.starting_balance)}</span> starting
          {pot.target ? <> · target <span className="gh-num">{formatGBP(pot.target)}</span></> : ''}
          {pot.target_date ? ` by ${formatMonthYear(pot.target_date)}` : ''}
        </div>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="min-h-11 min-w-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-accent transition-colors duration-150 hover:bg-[rgb(142_162_255/0.10)]"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => onDelete(pot.id)}
          className="min-h-11 min-w-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
        >
          Delete
        </button>
      </div>
    </li>
  )
}
