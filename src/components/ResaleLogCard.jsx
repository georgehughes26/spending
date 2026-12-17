import { useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import Card from './Card'
import CardAddButton from './CardAddButton'
import { GhostButton, inputClass, MainButton, Modal } from './health/parts'
import { formatGBP } from '../utils/format'

const today = () => new Date().toISOString().slice(0, 10)

// An entry saved under an option that's since been renamed or removed still
// needs to show (and stay selected) when you edit it.
function optionsWith(options, current) {
  return current && !options.some((o) => o.value === current) ? [...options, { value: current }] : options
}

function TypeSelect({ config, value, onChange }) {
  return (
    <select aria-label={config.typeLabel} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} cursor-pointer`}>
      {optionsWith(config.options, value).map((o) => (
        <option key={o.value} value={o.value}>{o.hint ? `${o.value} (${o.hint})` : o.value}</option>
      ))}
    </select>
  )
}

function ValueInput({ config, value, onChange, autoFocus = false }) {
  return (
    <div className="flex h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
      <input
        type="number"
        min="0"
        step={config.step}
        inputMode="decimal"
        autoFocus={autoFocus}
        aria-label={config.valueLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="gh-num w-full bg-transparent text-gh-ink outline-none"
      />
      <span className="gh-num shrink-0 text-gh-muted">{config.unitSuffix}</span>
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

function AddEntryModal({ config, onAdd, onClose }) {
  const [date, setDate] = useState(today)
  const [type, setType] = useState(config.options[0].value)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const valid = Number(value) > 0

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!valid) return
    setSaving(true)
    setError(null)
    try {
      await onAdd({ [config.dateField]: date || today(), [config.typeField]: type, [config.valueField]: Number(value) })
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <Modal title={config.addTitle} onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="mb-5 flex flex-col gap-3.5">
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          </Field>
          <Field label={config.typeLabel}>
            <TypeSelect config={config} value={type} onChange={setType} />
          </Field>
          <Field label={config.valueLabel}>
            <ValueInput config={config} value={value} onChange={setValue} autoFocus />
          </Field>
        </div>
        {error && <p className="mb-3 text-[13px] text-gh-red">{error}</p>}
        <div className="flex items-center gap-2.5 border-t border-gh-line pt-4">
          <MainButton type="submit" disabled={saving || !valid}>
            {saving ? 'Adding…' : 'Add'}
          </MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
        </div>
      </form>
    </Modal>
  )
}

function EntryRow({ config, entry, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false)
  const [date, setDate] = useState(entry[config.dateField])
  const [type, setType] = useState(entry[config.typeField])
  const [value, setValue] = useState(entry[config.valueField])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const cancel = () => {
    setDate(entry[config.dateField])
    setType(entry[config.typeField])
    setValue(entry[config.valueField])
    setError(null)
    setEditing(false)
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      await onUpdate(entry.id, { [config.dateField]: date, [config.typeField]: type, [config.valueField]: Number(value) || 0 })
      setEditing(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-3">
        <TypeSelect config={config} value={type} onChange={setType} />
        <div className="grid grid-cols-2 gap-2">
          <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
          <ValueInput config={config} value={value} onChange={setValue} />
        </div>
        {error && <p className="text-[13px] text-gh-red">{error}</p>}
        <div className="flex items-center gap-2 pt-1">
          <MainButton onClick={handleSave} disabled={saving || !date} className="min-h-9">
            Save
          </MainButton>
          <GhostButton onClick={cancel} className="min-h-9">Cancel</GhostButton>
        </div>
      </li>
    )
  }

  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className="min-w-0 text-gh-soft">
        {entry[config.typeField]} <span className="text-xs text-gh-faint">· <span className="gh-num whitespace-nowrap">{entry[config.dateField]}</span></span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <span className="text-right">
          <span className="gh-num block font-semibold text-gh-ink">{config.format(Number(entry[config.valueField]) || 0)}</span>
          {config.money && (
            <span className="gh-num block text-xs text-gh-muted">{formatGBP(config.money(entry[config.valueField]), { pence: true })}</span>
          )}
        </span>
        <button type="button" onClick={() => setEditing(true)} className="cursor-pointer text-xs font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft">
          Edit
        </button>
        <button type="button" onClick={() => onDelete(entry.id)} className="cursor-pointer text-xs font-semibold text-gh-red/85 transition-colors duration-150 hover:text-gh-red">
          Remove
        </button>
      </span>
    </li>
  )
}

// Mileage / hours-worked log: a + button opens a small add popup, and the
// history underneath works like Direct Costs (edit inline, remove). `log`
// is the page's useResaleLog result -- loaded there rather than in here so
// mileage can feed the profit totals and both can go in the export.
// Mileage also shows its £ value (config.money); hours are a record only.
export default function ResaleLogCard({ config, log }) {
  const { entries, loading, error, addEntry, updateEntry, deleteEntry } = log
  const [adding, setAdding] = useState(false)

  const total = entries.reduce((t, e) => t + (Number(e[config.valueField]) || 0), 0)
  const totalMoney = config.money
    ? Math.round(entries.reduce((t, e) => t + config.money(e[config.valueField]), 0) * 100) / 100
    : null

  return (
    <Card
      title={config.title}
      className="h-full"
      action={<CardAddButton label={config.addTitle} onClick={() => setAdding(true)} />}
    >
      {config.description && <p className="-mt-2.5 mb-3 max-w-[70ch] text-[13px] text-gh-muted">{config.description}</p>}

      {error ? (
        <p className="text-[13px] text-gh-red">
          Couldn't load {config.title.toLowerCase()}: {error}. If this says the table is missing, run
          supabase/migration_resale_mileage_hours.sql in the Supabase SQL Editor.
        </p>
      ) : loading && entries.length === 0 ? (
        <p className="text-[13px] text-gh-faint">Loading…</p>
      ) : entries.length > 0 ? (
        <ul className="flex max-h-96 flex-col divide-y divide-gh-divider overflow-y-auto">
          {entries.map((entry) => (
            <EntryRow key={entry.id} config={config} entry={entry} onUpdate={updateEntry} onDelete={deleteEntry} />
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-gh-faint">{config.emptyLabel}</p>
      )}

      {entries.length > 0 && (
        <div className="mt-3 flex items-center justify-between border-t border-gh-line pt-3 text-sm">
          <span className="text-gh-muted">Total</span>
          <span className="gh-num font-semibold text-gh-ink">
            {config.format(total)}
            {totalMoney != null && ` · ${formatGBP(totalMoney, { pence: true })}`}
          </span>
        </div>
      )}

      <AnimatePresence>
        {adding && <AddEntryModal config={config} onAdd={addEntry} onClose={() => setAdding(false)} />}
      </AnimatePresence>
    </Card>
  )
}
