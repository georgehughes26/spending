import { useState } from 'react'
import { todayStr } from '../../lib/health/dates'
import { RESULTS, SPORTS, START_DATE, money } from '../../lib/bets'
import { GhostButton, inputClass, MainButton, Modal } from '../health/parts'

function MoneyInput({ value, onChange }) {
  return (
    <span className="flex h-11 items-center rounded-lg border px-3 text-sm border-white/15 bg-white/5 focus-within:border-emerald-400">
      <span className=" text-zinc-400">£</span>
      <input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="w-full bg-transparent px-1 outline-none text-zinc-100"
      />
    </span>
  )
}

function Field({ label, className = '', children }) {
  return (
    <label className={`min-w-0 text-sm ${className}`}>
      <span className="mb-1 block text-zinc-400">{label}</span>
      {children}
    </label>
  )
}

// Adding, editing and settling are the same form. `bet` is only there when
// editing. Settling makes you pick a result, so one can't be saved by mistake.
export default function BetModal({ bet, settle = false, lastSport, onSave, onDelete, onClose }) {
  const [form, setForm] = useState({
    name: bet?.name ?? '',
    sport: bet?.sport ?? lastSport ?? SPORTS[0],
    result: settle ? null : bet?.result ?? 'pending',
    stake: bet ? String(bet.stake) : '',
    returns: ['won', 'each_way'].includes(bet?.result) ? String(bet.returns) : '',
    bet_date: bet?.bet_date ?? todayStr(),
  })
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState(null)
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }))

  const pending = form.result === 'pending'
  const paid = form.result === 'won' || form.result === 'each_way'
  const stake = Number(form.stake)
  const returns = paid ? Number(form.returns) : 0
  const hasMoney = form.stake !== '' && (!paid || form.returns !== '')
  const results = settle ? RESULTS.filter((r) => r.value !== 'pending') : RESULTS
  const valid = form.result && form.name.trim() && hasMoney && stake >= 0 && returns >= 0 && form.bet_date >= START_DATE && form.bet_date <= todayStr()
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
    <Modal title={settle ? 'Settle bet' : bet ? 'Edit bet' : 'Add bet'} onClose={onClose}>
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
          <span className="mb-1 block text-zinc-400">Result</span>
          <div className={`grid gap-2 ${settle ? 'grid-cols-3' : 'grid-cols-4'}`}>
            {results.map((r) => (
              <button
                key={r.value}
                type="button"
                aria-pressed={form.result === r.value}
                onClick={() => set('result')(r.value)}
                className={`min-h-11 cursor-pointer rounded-lg border text-sm font-medium ${
                  form.result === r.value
                    ? ' border-emerald-400 bg-emerald-500/10 text-emerald-400'
                    : ' border-white/15 text-zinc-400'
                }`}
              >
                {r.long ?? r.label}
              </button>
            ))}
          </div>
        </div>

        <Field label={form.result === 'each_way' ? 'Total stake' : 'Stake'} className={paid ? '' : 'col-span-2'}>
          <MoneyInput value={form.stake} onChange={set('stake')} />
        </Field>
        {paid && (
          <Field label="Returns (with stake)">
            <MoneyInput value={form.returns} onChange={set('returns')} />
          </Field>
        )}

        {hasMoney && pending && <p className="col-span-2 text-sm text-zinc-300" role="status">Left out of your profit until you settle it.</p>}
        {hasMoney && form.result && !pending && (
          <p className="col-span-2 text-sm text-zinc-300" role="status">
            {profit === 0 ? 'Broke even.' : <>{profit > 0 ? 'Profit' : 'Loss'} of <span className="font-semibold text-zinc-100">{money(Math.abs(profit))}</span>.</>}
            {form.result === 'won' && profit <= 0 && ' Did you include your stake in the returns?'}
          </p>
        )}
        {form.bet_date && form.bet_date < START_DATE && <p className="col-span-2 text-sm text-amber-400">The tracker starts on 1 December 2026.</p>}
        {form.bet_date > todayStr() && <p className="col-span-2 text-sm text-amber-400">The date can't be in the future.</p>}
        {error && <p className="col-span-2 text-sm text-red-400">{error}</p>}

        <div className="col-span-2 mt-1 flex flex-wrap items-center gap-3">
          <MainButton type="submit" disabled={saving || !valid}>{saving ? 'Saving…' : bet ? 'Save' : 'Add bet'}</MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          {bet && (
            <button
              type="button"
              disabled={saving}
              onClick={() => (confirming ? run(() => onDelete(bet.id)) : setConfirming(true))}
              className="ml-auto min-h-11 cursor-pointer px-2 text-sm font-medium hover:underline disabled:opacity-50 text-red-400"
            >
              {confirming ? 'Tap again to remove' : 'Remove'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
