import { useState } from 'react'
import { todayStr } from '../../lib/health/dates'
import { RESULTS, SPORTS, START_DATE, money } from '../../lib/bets'
import { GhostButton, inputClass, MainButton, Modal } from '../health/parts'

function MoneyInput({ value, onChange }) {
  return (
    <span className="flex h-11 items-center rounded-lg border border-zinc-300 bg-white px-3 text-sm focus-within:border-pink-600 dark:border-white/15 dark:bg-white/5 dark:focus-within:border-emerald-400">
      <span className="text-zinc-500 dark:text-zinc-400">£</span>
      <input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="w-full bg-transparent px-1 text-zinc-900 outline-none dark:text-zinc-100"
      />
    </span>
  )
}

function Field({ label, className = '', children }) {
  return (
    <label className={`min-w-0 text-sm ${className}`}>
      <span className="mb-1 block text-zinc-600 dark:text-zinc-400">{label}</span>
      {children}
    </label>
  )
}

// Adding and editing are the same form. `bet` is only there when editing.
export default function BetModal({ bet, lastSport, onSave, onDelete, onClose }) {
  const [form, setForm] = useState({
    name: bet?.name ?? '',
    sport: bet?.sport ?? lastSport ?? SPORTS[0],
    result: bet?.result ?? 'won',
    stake: bet ? String(bet.stake) : '',
    returns: bet && bet.result !== 'lost' ? String(bet.returns) : '',
    bet_date: bet?.bet_date ?? todayStr(),
  })
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState(null)
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }))

  const lost = form.result === 'lost'
  const stake = Number(form.stake)
  const returns = lost ? 0 : Number(form.returns)
  const hasMoney = form.stake !== '' && (lost || form.returns !== '')
  const valid = form.name.trim() && hasMoney && stake >= 0 && returns >= 0 && form.bet_date >= START_DATE && form.bet_date <= todayStr()
  const profit = Math.round((returns - stake) * 100) / 100
  const sports = SPORTS.includes(form.sport) ? SPORTS : [...SPORTS, form.sport]

  const run = async (work) => {
    setSaving(true)
    setError(null)
    try {
      await work()
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const submit = (e) => {
    e.preventDefault()
    if (valid) run(() => onSave({ ...form, name: form.name.trim(), stake, returns }))
  }

  return (
    <Modal title={bet ? 'Edit bet' : 'Add bet'} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2">
          <input type="text" autoFocus={!bet} maxLength={80} value={form.name} onChange={(e) => set('name')(e.target.value)} placeholder="e.g. Saturday acca" className={inputClass} />
        </Field>
        <Field label="Sport">
          <select value={form.sport} onChange={(e) => set('sport')(e.target.value)} className={inputClass}>
            {sports.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Date">
          <input type="date" min={START_DATE} max={todayStr()} value={form.bet_date} onChange={(e) => set('bet_date')(e.target.value)} className={inputClass} />
        </Field>

        <div className="col-span-2 text-sm">
          <span className="mb-1 block text-zinc-600 dark:text-zinc-400">Result</span>
          <div className="grid grid-cols-3 gap-2">
            {RESULTS.map((r) => (
              <button
                key={r.value}
                type="button"
                aria-pressed={form.result === r.value}
                onClick={() => set('result')(r.value)}
                className={`min-h-11 cursor-pointer rounded-lg border text-sm font-medium ${
                  form.result === r.value
                    ? 'border-pink-600 bg-pink-50 text-pink-700 dark:border-emerald-400 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'border-zinc-300 text-zinc-600 dark:border-white/15 dark:text-zinc-400'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <Field label={form.result === 'each_way' ? 'Total stake (both halves)' : 'Stake'} className={lost ? 'col-span-2' : ''}>
          <MoneyInput value={form.stake} onChange={set('stake')} />
        </Field>
        {!lost && (
          <Field label="Returns (with stake)">
            <MoneyInput value={form.returns} onChange={set('returns')} />
          </Field>
        )}

        {hasMoney && (
          <p className="col-span-2 text-sm text-zinc-700 dark:text-zinc-300" role="status">
            {profit === 0 ? 'Broke even.' : <>{profit > 0 ? 'Profit' : 'Loss'} of <span className="font-semibold text-zinc-900 dark:text-zinc-100">{money(Math.abs(profit))}</span>.</>}
            {form.result === 'won' && profit <= 0 && ' Did you include your stake in the returns?'}
          </p>
        )}
        {form.bet_date && form.bet_date < START_DATE && <p className="col-span-2 text-sm text-amber-700 dark:text-amber-400">The tracker starts on 1 December 2026.</p>}
        {form.bet_date > todayStr() && <p className="col-span-2 text-sm text-amber-700 dark:text-amber-400">The date can't be in the future.</p>}
        {error && <p className="col-span-2 text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="col-span-2 mt-1 flex flex-wrap items-center gap-3">
          <MainButton type="submit" disabled={saving || !valid}>{saving ? 'Saving…' : bet ? 'Save' : 'Add bet'}</MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          {bet && (
            <button
              type="button"
              disabled={saving}
              onClick={() => (confirming ? run(() => onDelete(bet.id)) : setConfirming(true))}
              className="ml-auto min-h-11 cursor-pointer px-2 text-sm font-medium text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
            >
              {confirming ? 'Tap again to remove' : 'Remove'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
