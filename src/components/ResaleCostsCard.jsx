import { useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import Card from './Card'
import CardAddButton from './CardAddButton'
import { GhostButton, inputClass, MainButton, Modal } from './health/parts'
import { formatGBP } from '../utils/format'

const today = () => new Date().toISOString().slice(0, 10)

// The two lists that share the resale_general_costs table, keyed by its
// `kind` column ('cost' / 'expense' in the database).
const COST_LISTS = {
  cost: {
    title: 'Direct Costs',
    description: "Costs of selling that aren't tied to one item, like namesets and mailing bags. Taken off sales, along with your stock costs, for Gross Profit.",
    addTitle: 'Add direct cost',
    placeholder: 'e.g. Mailing bags',
    emptyLabel: 'No direct costs yet.',
  },
  expense: {
    title: 'Overheads',
    description: 'Running costs of the business, like subscriptions, the web domain or ads. Taken off Gross Profit for Net Profit.',
    addTitle: 'Add overhead',
    placeholder: 'e.g. Claude Pro',
    emptyLabel: 'No overheads yet.',
  },
}

function AmountInput({ value, onChange, label }) {
  return (
    <div className="flex h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
      <span className="gh-num text-gh-muted">£</span>
      <input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="gh-num w-full bg-transparent px-1 text-gh-ink outline-none"
      />
    </div>
  )
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] text-gh-muted">{label}</span>
      {children}
    </label>
  )
}

function AddCostModal({ kind, onAdd, onClose }) {
  const list = COST_LISTS[kind]
  const [label, setLabel] = useState('')
  const [boughtFrom, setBoughtFrom] = useState('')
  const [date, setDate] = useState(today)
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!label.trim()) return
    setSaving(true)
    setError(null)
    try {
      await onAdd(label.trim(), Number(amount) || 0, date || today(), boughtFrom.trim() || null, kind)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <Modal title={list.addTitle} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="mb-5 flex flex-col gap-3.5">
          <Field label="What was it?">
            <input type="text" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder={list.placeholder} className={inputClass} />
          </Field>
          <Field label="Bought from (optional)">
            <input type="text" value={boughtFrom} onChange={(e) => setBoughtFrom(e.target.value)} className={inputClass} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Amount">
              <AmountInput value={amount} onChange={setAmount} />
            </Field>
          </div>
        </div>
        {error && <p className="mb-3 text-[13px] text-gh-red">{error}</p>}
        <div className="flex items-center gap-2.5 border-t border-gh-line pt-4">
          <MainButton type="submit" disabled={saving || !label.trim()}>
            {saving ? 'Adding…' : 'Add'}
          </MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
        </div>
      </form>
    </Modal>
  )
}

function CostRow({ cost, onUpdate, onDelete, moveTo }) {
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(cost.label)
  const [amount, setAmount] = useState(cost.amount)
  const [date, setDate] = useState(cost.cost_date)
  const [boughtFrom, setBoughtFrom] = useState(cost.bought_from ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      await onUpdate(cost.id, { label, amount: Number(amount) || 0, cost_date: date, bought_from: boughtFrom.trim() || null })
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleMove = async () => {
    setSaving(true)
    setError(null)
    try {
      await onUpdate(cost.id, { kind: moveTo })
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-3">
        <input type="text" aria-label="Label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" className={inputClass} />
        <input type="text" aria-label="Bought from" value={boughtFrom} onChange={(e) => setBoughtFrom(e.target.value)} placeholder="Bought from (optional)" className={inputClass} />
        <div className="grid grid-cols-2 gap-2">
          <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          <AmountInput label="Amount" value={amount} onChange={setAmount} />
        </div>
        {error && <p className="text-[13px] text-gh-red">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <MainButton onClick={handleSave} disabled={saving || !label.trim()} className="min-h-9">
            Save
          </MainButton>
          <GhostButton onClick={() => setEditing(false)} className="min-h-9">Cancel</GhostButton>
          <button
            type="button"
            onClick={handleMove}
            disabled={saving}
            className="ml-auto min-h-9 cursor-pointer px-1 text-xs font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft disabled:opacity-50"
          >
            Move to {COST_LISTS[moveTo].title}
          </button>
        </div>
      </li>
    )
  }

  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="min-w-0 text-gh-soft">
        {cost.label}{' '}
        <span className="text-xs text-gh-faint">
          · <span className="gh-num whitespace-nowrap">{cost.cost_date}</span>
          {cost.bought_from ? ` · ${cost.bought_from}` : ''}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <span className="gh-num font-semibold text-gh-ink">{formatGBP(cost.amount, { pence: true })}</span>
        <button type="button" onClick={() => setEditing(true)} className="cursor-pointer text-xs font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft">
          Edit
        </button>
        <button type="button" onClick={() => onDelete(cost.id)} className="cursor-pointer text-xs font-semibold text-gh-red/85 transition-colors duration-150 hover:text-gh-red">
          Remove
        </button>
      </span>
    </li>
  )
}

// Direct Costs or Overheads -- costs not tied to any one item, one card per
// kind side by side under the stock list. Both work identically; they only
// differ in which profit figure they come off. Adding goes through the +
// pop-up, same as the Mileage / Hours Worked cards.
export default function ResaleCostsCard({ kind, costs, onAdd, onUpdate, onDelete }) {
  const list = COST_LISTS[kind]
  const otherKind = kind === 'cost' ? 'expense' : 'cost'
  const [adding, setAdding] = useState(false)

  const total = costs.reduce((t, c) => t + (Number(c.amount) || 0), 0)

  return (
    <Card title={list.title} className="h-full" action={<CardAddButton label={list.addTitle} onClick={() => setAdding(true)} />}>
      <p className="-mt-2.5 mb-3 max-w-[70ch] text-[13px] text-gh-muted">{list.description}</p>
      {costs.length > 0 ? (
        <ul className="flex max-h-96 flex-col divide-y divide-gh-divider overflow-y-auto">
          {costs.map((cost) => (
            <CostRow key={cost.id} cost={cost} onUpdate={onUpdate} onDelete={onDelete} moveTo={otherKind} />
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-gh-faint">{list.emptyLabel}</p>
      )}
      {costs.length > 0 && (
        <div className="mt-3 flex items-center justify-between border-t border-gh-line pt-3 text-sm">
          <span className="text-gh-muted">Total</span>
          <span className="gh-num font-semibold text-gh-ink">{formatGBP(total, { pence: true })}</span>
        </div>
      )}

      <AnimatePresence>
        {adding && <AddCostModal kind={kind} onAdd={onAdd} onClose={() => setAdding(false)} />}
      </AnimatePresence>
    </Card>
  )
}
