import { useState } from 'react'
import Card from './Card'
import { GhostButton, inputClass, MainButton } from './health/parts'
import { formatGBP, formatMonthYear } from '../utils/format'

function AmountInput({ value, onChange, placeholder, label }) {
  return (
    <div className="flex h-11 w-32 shrink-0 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
      <span className="gh-num text-gh-muted">£</span>
      <input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="gh-num w-full min-w-0 bg-transparent px-1 text-gh-ink outline-none"
      />
    </div>
  )
}

function FixedCostRow({ cost, onUpdate, onRemove, removeLabel, showRange }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(cost.name)
  const [amount, setAmount] = useState(cost.amount)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    try {
      await onUpdate(cost.id, { name, amount: Number(amount) || 0 })
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
        <input type="text" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} sm:flex-1`} />
        <div className="flex items-center gap-2">
          <AmountInput label="Amount" value={amount} onChange={setAmount} />
          <MainButton onClick={handleSave} disabled={saving} className="min-h-11">Save</MainButton>
          <GhostButton onClick={() => setEditing(false)} className="min-h-11">Cancel</GhostButton>
        </div>
      </li>
    )
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
      <div className="min-w-0">
        <span className="text-gh-soft">{cost.name}</span>
        {showRange && cost.start_month && (
          <div className="text-xs text-gh-faint">
            {cost.end_month
              ? `${formatMonthYear(cost.start_month)} – ${formatMonthYear(cost.end_month)}`
              : `Since ${formatMonthYear(cost.start_month)}`}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1">
        <span className="gh-num mr-2 font-semibold text-gh-ink">{formatGBP(cost.amount)}</span>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="min-h-11 min-w-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-accent transition-colors duration-150 hover:bg-[rgb(142_162_255/0.10)]"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={() => onRemove(cost.id)}
          className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold whitespace-nowrap text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
        >
          {removeLabel}
        </button>
      </div>
    </li>
  )
}

export default function FixedCostsCard({
  costs,
  total,
  addCost,
  updateCost,
  onRemove,
  removeLabel = 'Delete',
  showRange = false,
  description = 'Recurring costs like rent, subscriptions, or council tax. The same total applies every month until you change something here.',
  emptyLabel = 'No fixed costs added yet.',
}) {
  const [newName, setNewName] = useState('')
  const [newAmount, setNewAmount] = useState('')
  const [adding, setAdding] = useState(false)

  const handleAdd = async (e) => {
    e.preventDefault()
    if (!newName.trim()) return
    setAdding(true)
    try {
      await addCost(newName.trim(), Number(newAmount) || 0)
      setNewName('')
      setNewAmount('')
    } finally {
      setAdding(false)
    }
  }

  return (
    <Card title="Fixed Monthly Costs">
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">{description}</p>

      {costs.length === 0 ? (
        <p className="mb-4 text-[13px] text-gh-faint">{emptyLabel}</p>
      ) : (
        <ul className="mb-4 flex flex-col divide-y divide-gh-divider">
          {costs.map((cost) => (
            <FixedCostRow
              key={cost.id}
              cost={cost}
              onUpdate={updateCost}
              onRemove={onRemove}
              removeLabel={removeLabel}
              showRange={showRange}
            />
          ))}
        </ul>
      )}

      <form onSubmit={handleAdd} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          aria-label="New fixed cost"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="e.g. Rent"
          className={`${inputClass} sm:flex-1`}
        />
        <div className="flex items-center gap-2">
          <AmountInput label="New fixed cost amount" value={newAmount} onChange={setNewAmount} placeholder="0" />
          <MainButton type="submit" disabled={adding || !newName.trim()} className="min-h-11 flex-1 sm:flex-none">
            Add
          </MainButton>
        </div>
      </form>

      <div className="mt-4 flex items-center justify-between border-t border-gh-line pt-4 text-sm">
        <span className="text-gh-muted">Total fixed costs</span>
        <span className="gh-num font-semibold text-gh-ink">{formatGBP(total)}</span>
      </div>
    </Card>
  )
}
