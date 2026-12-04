import { useState } from 'react'
import { GhostButton, inputClass, MainButton, Modal } from '../health/parts'
import { NOT_SPENDING, merchantKey, suggestionFor } from '../../lib/payments/sorting'
import { formatGBP } from '../../utils/format'
import { dayMonth, weekday } from '../../lib/health/dates'

const pence = (v) => Math.round((Number(v) || 0) * 100)
const money = (v) => formatGBP(v, { pence: true })

// Change what a payment counts as: split it across categories, or count only
// part of it (say a friend paid you back half). Amounts here are always
// positive; a refund's are stored as negative.
export default function SplitModal({ payment, categories, rules, onSave, onClose }) {
  const total = Math.abs(Number(payment.amount))
  const sign = Number(payment.amount) < 0 ? -1 : 1
  const refund = sign < 0
  const guess = suggestionFor(payment, rules)
  const [parts, setParts] = useState(() => {
    if (payment.parts?.length) return payment.parts.map((p) => ({ category: p.category, amount: String(Math.abs(Number(p.amount))) }))
    return [{ category: guess || categories[0] || '', amount: String(total) }]
  })
  const [note, setNote] = useState(payment.note ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const counted = parts.reduce((t, p) => t + pence(p.amount), 0)
  const left = pence(total) - counted
  const valid = parts.length > 0 && parts.every((p) => p.category && pence(p.amount) > 0) && left >= 0
  const options = [...new Set([...categories, ...parts.map((p) => p.category).filter(Boolean)])]
  const set = (i, key) => (e) => setParts((list) => list.map((p, n) => (n === i ? { ...p, [key]: e.target.value } : p)))

  const save = async (change) => {
    setSaving(true)
    setError(null)
    try {
      await onSave(change)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const submit = (e) => {
    e.preventDefault()
    if (!valid) return
    const saved = parts.map((p) => ({ category: p.category, amount: (sign * pence(p.amount)) / 100 }))
    // Learnt for next time only when the whole payment went to one category.
    const whole = saved.length === 1 && left === 0
    save({ id: payment.id, date: payment.date, status: 'sorted', parts: saved, note: note.trim() || null, ...(whole ? { rule: { merchant_key: merchantKey(payment.merchant), category: saved[0].category } } : {}) })
  }

  const notSpending = () => save({ id: payment.id, date: payment.date, status: 'ignored', parts: [], note: note.trim() || null, rule: { merchant_key: merchantKey(payment.merchant), category: NOT_SPENDING } })

  return (
    <Modal title={payment.merchant} onClose={onClose}>
      <p className="mb-4 text-sm text-zinc-400">
        {refund ? 'Money back' : 'Paid'} <span className="font-semibold text-zinc-100">{money(total)}</span> on {weekday(payment.date)} {dayMonth(payment.date)}
      </p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <span className="text-sm text-zinc-400">{refund ? 'Take it off' : 'Count it as'}</span>
        {parts.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <select aria-label={`Category ${i + 1}`} value={p.category} onChange={set(i, 'category')} className={`${inputClass} flex-1`}>
              {options.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <span className="flex h-11 w-28 shrink-0 items-center rounded-lg border border-white/15 bg-white/5 px-3 text-sm focus-within:border-neon-green">
              <span className="text-zinc-400">£</span>
              <input aria-label={`Amount ${i + 1}`} type="number" min="0" step="0.01" inputMode="decimal" value={p.amount} onChange={set(i, 'amount')} className="w-full bg-transparent px-1 text-zinc-100 outline-none" />
            </span>
            {parts.length > 1 && (
              <button type="button" aria-label={`Remove category ${i + 1}`} onClick={() => setParts((list) => list.filter((_, n) => n !== i))} className="h-11 w-8 shrink-0 cursor-pointer text-lg text-zinc-400 hover:text-neon-red">×</button>
            )}
          </div>
        ))}
        <button type="button" onClick={() => setParts((list) => [...list, { category: options.find((c) => !list.some((p) => p.category === c)) ?? options[0], amount: left > 0 ? String(left / 100) : '' }])} className="self-start cursor-pointer text-sm font-medium text-neon-green hover:underline">
          + Split into another category
        </button>

        <p className="text-sm text-zinc-300" role="status">
          {left < 0 ? <span className="text-neon-yellow">That's {money(-left / 100)} more than the payment.</span>
            : left > 0 ? <>Not counted: <span className="font-semibold text-zinc-100">{money(left / 100)}</span> (like money a friend paid back)</>
              : 'All of it counted.'}
        </p>

        <label className="text-sm">
          <span className="mb-1 block text-zinc-400">Note (optional)</span>
          <input type="text" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Half was Sam's" className={inputClass} />
        </label>

        {error && <p className="text-sm text-neon-red">{error}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <MainButton type="submit" disabled={saving || !valid}>{saving ? 'Saving…' : 'Save'}</MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <button type="button" disabled={saving} onClick={notSpending} className="ml-auto min-h-11 cursor-pointer px-2 text-sm font-medium text-zinc-300 hover:underline disabled:opacity-50">
            Not spending
          </button>
        </div>
      </form>
    </Modal>
  )
}
