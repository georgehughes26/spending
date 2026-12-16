import { useId, useState } from 'react'
import { todayStr } from '../../lib/health/dates'
import { RESULTS, SPORTS, START_DATE } from '../../lib/bets'
import { MainButton, Modal, SmallButton } from './parts'
import { FIELD, gbp } from './look'

function MoneyInput({ value, onChange }) {
  return (
    <span className="flex min-h-11 items-center rounded-lg border border-[#262A34] bg-[#0A0B0E] px-3 text-sm transition-colors duration-150 focus-within:border-[#8EA2FF]">
      <span className="text-[#6E7584]" aria-hidden="true">£</span>
      <input
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="gh-num w-full bg-transparent px-1 text-[#E8EAF0] outline-none focus-visible:outline-none"
      />
    </span>
  )
}

function Field({ label, className = '', children }) {
  return (
    <label className={`min-w-0 ${className}`}>
      <span className="mb-1.5 block text-[13px] text-[#9BA1AE]">{label}</span>
      {children}
    </label>
  )
}

// Adding, editing and settling are the same form. `bet` is only there when
// editing. Settling makes you pick a result, so one can't be saved by mistake.
// A new bet starts on the sport and date of `last`, the bet added before it, so a
// run of bets from one day goes in without picking the date each time.
export default function BetModal({ bet, settle = false, last, onSave, onDelete, onClose }) {
  const today = todayStr()
  const dateId = useId()
  const lastDate = last?.bet_date >= START_DATE && last.bet_date <= today ? last.bet_date : today
  const [form, setForm] = useState({
    name: bet?.name ?? '',
    sport: bet?.sport ?? last?.sport ?? SPORTS[0],
    result: settle ? null : bet?.result ?? 'pending',
    stake: bet ? String(bet.stake) : '',
    returns: ['won', 'each_way'].includes(bet?.result) ? String(bet.returns) : '',
    bet_date: bet?.bet_date ?? lastDate,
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
      <form onSubmit={submit} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <Field label="Name" className="col-span-2">
          <input type="text" autoFocus={!bet} maxLength={80} value={form.name} onChange={(e) => set('name')(e.target.value)} placeholder="e.g. Saturday acca" className={FIELD} />
        </Field>
        <Field label="Sport">
          <select value={form.sport} onChange={(e) => set('sport')(e.target.value)} className={`${FIELD} cursor-pointer`}>
            {sports.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <div className="min-w-0">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <label htmlFor={dateId} className="text-[13px] text-[#9BA1AE]">Date</label>
            {form.bet_date !== today && (
              <button
                type="button"
                onClick={() => set('bet_date')(today)}
                className="gh-quiet -my-2 cursor-pointer px-1 py-2 text-[13px] font-semibold text-[#8EA2FF]"
              >
                Today
              </button>
            )}
          </div>
          <input
            id={dateId}
            type="date"
            min={START_DATE}
            max={today}
            value={form.bet_date}
            onChange={(e) => set('bet_date')(e.target.value)}
            className={`${FIELD} gh-num`}
          />
        </div>

        <div className="col-span-2">
          <span className="mb-1.5 block text-[13px] text-[#9BA1AE]" id="bet-result-label">Result</span>
          <div
            role="group"
            aria-labelledby="bet-result-label"
            className={`grid gap-1 rounded-[10px] border border-[#1E2129] bg-[#0A0B0E] p-1 ${settle ? 'grid-cols-3' : 'grid-cols-4'}`}
          >
            {results.map((r) => {
              const on = form.result === r.value
              return (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set('result')(r.value)}
                  className={`min-h-10 cursor-pointer rounded-[7px] px-1 text-sm whitespace-nowrap ${
                    on ? 'bg-[#E8EAF0] font-semibold text-[#0A0B0E]' : 'gh-quiet font-medium text-[#9BA1AE]'
                  }`}
                >
                  {r.long ?? r.label}
                </button>
              )
            })}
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

        {hasMoney && pending && <p className="col-span-2 text-[13px] text-[#C9CEDA]" role="status">Left out of your profit until you settle it.</p>}
        {hasMoney && form.result && !pending && (
          <p className="col-span-2 text-[13px] text-[#C9CEDA]" role="status">
            {profit === 0 ? (
              'Broke even.'
            ) : (
              <>
                {profit > 0 ? 'Profit' : 'Loss'} of{' '}
                <span className="gh-num font-semibold" style={{ color: profit > 0 ? '#3DDC97' : '#FF7A7A' }}>{gbp(Math.abs(profit))}</span>.
              </>
            )}
            {form.result === 'won' && profit <= 0 && ' Did you include your stake in the returns?'}
          </p>
        )}
        {form.bet_date && form.bet_date < START_DATE && <p className="col-span-2 text-[13px] text-[#F5B841]">The tracker starts on 1 December 2026.</p>}
        {form.bet_date > todayStr() && <p className="col-span-2 text-[13px] text-[#F5B841]">The date can't be in the future.</p>}
        {error && <p className="col-span-2 text-[13px] text-[#FF7A7A]">{error}</p>}

        <div className="col-span-2 mt-1 flex flex-wrap items-center gap-2.5 border-t border-[#1E2129] pt-4">
          <MainButton type="submit" disabled={saving || !valid}>{saving ? 'Saving…' : bet ? 'Save' : 'Add bet'}</MainButton>
          <SmallButton className="min-h-10" onClick={onClose}>Cancel</SmallButton>
          {bet && (
            <button
              type="button"
              disabled={saving}
              onClick={() => (confirming ? run(() => onDelete(bet.id)) : setConfirming(true))}
              className="ml-auto min-h-10 cursor-pointer rounded-lg px-2 text-[13px] font-semibold text-[#FF7A7A] transition-colors duration-150 hover:bg-[rgb(255_122_122/0.10)] disabled:opacity-50"
            >
              {confirming ? 'Tap again to remove' : 'Remove'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
