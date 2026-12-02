import { useState } from 'react'
import { GhostButton, inputClass, MainButton, Modal } from './parts'

const FIELDS = [
  ['goal_weight', 'Goal weight (kg)', 'number'],
  ['kcal_target', 'Calories a day', 'number'],
  ['pace_min', 'Slowest pace (kg a week)', 'number'],
  ['pace_max', 'Fastest pace (kg a week)', 'number'],
  ['protein_target', 'Protein a day (g)', 'number'],
  ['water_target_ml', 'Water a day (ml)', 'number'],
  ['time_off_start', 'Time off from', 'date'],
  ['time_off_end', 'Time off until', 'date'],
]

export default function TargetsModal({ settings, onSave, onClose }) {
  const [form, setForm] = useState(Object.fromEntries(FIELDS.map(([k]) => [k, settings[k] ?? ''])))
  const [error, setError] = useState(null)

  const save = async (e) => {
    e.preventDefault()
    const fields = Object.fromEntries(FIELDS.map(([k, , type]) => [k, type === 'date' ? form[k] || null : Number(form[k])]))
    if (FIELDS.some(([k, , type]) => type === 'number' && !(fields[k] > 0))) return setError('Every number needs to be above 0.')
    if (fields.pace_min > fields.pace_max) return setError('The slowest pace needs to be below the fastest.')
    try {
      await onSave(fields)
      onClose()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <Modal title="Targets" onClose={onClose}>
      <form onSubmit={save} className="grid grid-cols-2 gap-3">
        {FIELDS.map(([key, label, type]) => (
          <label key={key} className="text-sm">
            <span className="mb-1 block text-zinc-600 dark:text-zinc-400">{label}</span>
            <input type={type} step="any" min={type === 'number' ? 0 : undefined} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className={inputClass} />
          </label>
        ))}
        {error && <p className="col-span-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="col-span-2 flex gap-3">
          <MainButton type="submit">Save</MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
        </div>
      </form>
    </Modal>
  )
}
