import { useState } from 'react'
import { GhostButton, inputClass, MainButton, Modal } from '../health/parts'
import { NOT_SPENDING, merchantKey, paidWhen, suggestionFor } from '../../lib/payments/sorting'
import { formatGBP } from '../../utils/format'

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
      <p className="-mt-3 mb-4 text-[13px] text-gh-muted">
        {refund ? 'Money back' : 'Paid'} <span className="gh-num font-semibold text-gh-ink">{money(total)}</span> on {paidWhen(payment)}
      </p>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <span className="text-[13px] text-gh-muted">{refund ? 'Take it off' : 'Count it as'}</span>
        {parts.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <select aria-label={`Category ${i + 1}`} value={p.category} onChange={set(i, 'category')} className={`${inputClass} flex-1 cursor-pointer`}>
              {options.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <span className="flex h-11 w-28 shrink-0 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
              <span className="gh-num text-gh-muted">£</span>
              <input aria-label={`Amount ${i + 1}`} type="number" min="0" step="0.01" inputMode="decimal" value={p.amount} onChange={set(i, 'amount')} className="gh-num w-full min-w-0 bg-transparent px-1 text-gh-ink outline-none" />
            </span>
            {parts.length > 1 && (
              <button type="button" aria-label={`Remove category ${i + 1}`} onClick={() => setParts((list) => list.filter((_, n) => n !== i))} className="h-11 w-8 shrink-0 cursor-pointer text-lg text-gh-muted transition-colors duration-150 hover:text-gh-red">×</button>
            )}
          </div>
        ))}
        <button type="button" onClick={() => setParts((list) => [...list, { category: options.find((c) => !list.some((p) => p.category === c)) ?? options[0], amount: left > 0 ? String(left / 100) : '' }])} className="min-h-9 self-start cursor-pointer text-[13px] font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft">
          + Split into another category
        </button>

        <p className="text-[13px] text-gh-soft" role="status">
          {left < 0 ? <span className="text-gh-amber">That's {money(-left / 100)} more than the payment.</span>
            : left > 0 ? <>Not counted: <span className="gh-num font-semibold text-gh-ink">{money(left / 100)}</span> (like money a friend paid back)</>
              : 'All of it counted.'}
        </p>

        <label className="block">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Note (optional)</span>
          <input type="text" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Half was Sam's" className={inputClass} />
        </label>

        {error && <p className="text-[13px] text-gh-red">{error}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2.5 border-t border-gh-line pt-4">
          <MainButton type="submit" disabled={saving || !valid}>{saving ? 'Saving…' : 'Save'}</MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <button type="button" disabled={saving} onClick={notSpending} className="gh-quiet ml-auto min-h-10 cursor-pointer px-2 text-[13px] font-semibold text-gh-muted disabled:opacity-50">
            Not spending
          </button>
        </div>
      </form>
    </Modal>
  )
}
