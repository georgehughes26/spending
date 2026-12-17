import { useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import Card from '../Card'
import { GhostButton, inputClass } from '../health/parts'
import { NOT_SPENDING, countedOf, paidWhen as when, sortAs, suggestionFor } from '../../lib/payments/sorting'
import { formatGBP } from '../../utils/format'
import SplitModal from './SplitModal'
import { monthForDate } from '../../lib/money/insights'
import { dayMonth } from '../../lib/health/dates'

const money = (v) => formatGBP(Math.abs(Number(v) || 0), { pence: true })
const amountText = (p) => (Number(p.amount) < 0 ? `+${money(p.amount)}` : money(p.amount))
const NONE = '__none'
const PAGE = 15

function sortedText(p) {
  if (p.status === 'ignored') return 'Not spending'
  const parts = (p.parts ?? []).map((part) => (p.parts.length > 1 ? `${part.category} ${money(part.amount)}` : part.category))
  const left = Math.abs(Number(p.amount)) - Math.abs(countedOf(p))
  return parts.join(', ') + (left > 0.004 ? ` · ${money(left)} not counted` : '')
}

function Row({ payment, children }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm">
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate font-medium text-gh-ink">{payment.merchant}</span>
        <span className="block text-xs text-gh-faint">{when(payment)}{payment.note ? ` · ${payment.note}` : ''}</span>
      </span>
      <span className={`gh-num shrink-0 font-semibold ${Number(payment.amount) < 0 ? 'text-gh-green' : 'text-gh-ink'}`}>{amountText(payment)}</span>
      {children}
    </li>
  )
}

// Upload a statement, then sort each payment into a category. Sorted payments
// fill in that week's spending below.
export default function PaymentsCard({ payments, rules, categories, toSortElsewhere, entries = [], selectedMonth, onPickMonth, loading, error, onUpload, onChange }) {
  const fileInput = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [showSorted, setShowSorted] = useState(false)
  const [showDeleted, setShowDeleted] = useState(false)
  const [shown, setShown] = useState(PAGE)

  const toSort = payments.filter((p) => p.status === 'to_sort')
  const sorted = payments.filter((p) => p.status === 'sorted' || p.status === 'ignored')
  const deleted = payments.filter((p) => p.status === 'deleted')
  const guessed = toSort.map((p) => [p, suggestionFor(p, rules)]).filter(([, g]) => g !== undefined && (g === NOT_SPENDING || categories.includes(g)))

  const run = async (changes) => {
    setBusy(true)
    setActionError(null)
    try {
      await onChange(changes)
    } catch (err) {
      setActionError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const upload = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    setNotice(null)
    try {
      setNotice(await onUpload(file))
    } catch (err) {
      setNotice({ problems: [err.message] })
    } finally {
      setUploading(false)
    }
  }

  // Payments to sort in other months, by month, and any that fall between
  // two months' payday dates, so belong to no month at all.
  const otherMonths = {}
  const between = []
  for (const date of toSortElsewhere) {
    const month = monthForDate(entries, date)
    if (!month) between.push(date)
    else if (month !== selectedMonth) otherMonths[month] = (otherMonths[month] ?? 0) + 1
  }
  const monthName = (m) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}T00:00:00Z`))
  return (
    <Card
      title="Payments"
      action={<GhostButton onClick={() => fileInput.current?.click()} disabled={uploading}>{uploading ? 'Reading…' : 'Upload statement'}</GhostButton>}
    >
      <input ref={fileInput} type="file" accept="application/pdf,.pdf" onChange={upload} className="hidden" aria-label="Statement PDF" />
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
        Monzo payments arrive here by themselves. For Trading 212 card payments, upload the card statement (a PDF). Sorted payments fill in that week's spending below, in place of anything typed in.
      </p>

      {notice?.added != null && (
        <p className="mb-3 text-[13px] text-gh-green" role="status">
          {notice.added} new payment{notice.added === 1 ? '' : 's'} added{notice.skipped ? `, ${notice.skipped} already in` : ''}.
        </p>
      )}
      {notice?.problems?.map((p) => <p key={p} className="mb-3 text-[13px] text-gh-amber">{p}</p>)}
      {error && <p className="mb-3 text-[13px] text-gh-red">Couldn't load payments: {error}. If this says the table is missing, run supabase/migration_payments.sql in the Supabase SQL Editor.</p>}
      {actionError && <p className="mb-3 text-[13px] text-gh-red">{actionError}</p>}
      {Object.keys(otherMonths).length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-gh-soft">
          <span>Also to sort:</span>
          {Object.entries(otherMonths).sort().map(([month, n]) => (
            <button key={month} type="button" onClick={() => onPickMonth?.(month)} className="min-h-9 cursor-pointer rounded-full border border-gh-accent bg-gh-accent/12 px-3.5 text-[13px] font-semibold text-gh-ink transition-colors duration-150 hover:bg-gh-accent/22">
              {monthName(month)} <span className="gh-num text-gh-accent-soft">({n})</span>
            </button>
          ))}
        </div>
      )}
      {between.length > 0 && (
        <p className="mb-3 rounded-[10px] border border-gh-amber/35 bg-gh-amber/10 px-3 py-2 text-[13px] text-gh-amber">
          {between.length} payment{between.length === 1 ? '' : 's'} on {[...new Set(between)].sort().map(dayMonth).join(', ')} {between.length === 1 ? "isn't" : "aren't"} in any month: {between.length === 1 ? 'it falls' : 'they fall'} between one month's payday and the next. Change that month's "Payday to", or the next month's "Payday from", to include {between.length === 1 ? 'it' : 'them'}.
        </p>
      )}

      {loading ? (
        <p className="text-[13px] text-gh-faint">Loading…</p>
      ) : toSort.length === 0 ? (
        <p className="text-[13px] text-gh-muted">{payments.length ? 'All sorted for this month.' : 'No payments for this month yet.'}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">To sort <span className="gh-num">({toSort.length})</span></h3>
            {guessed.length > 1 && (
              <GhostButton disabled={busy} onClick={() => run(guessed.map(([p, g]) => sortAs(p, g)))}>Use all {guessed.length} suggestions</GhostButton>
            )}
          </div>
          <ul className="divide-y divide-gh-divider">
            {toSort.slice(0, shown).map((p) => {
              const guess = suggestionFor(p, rules)
              const known = guess === NOT_SPENDING || categories.includes(guess)
              return (
                <Row key={p.id} payment={p}>
                  <span className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
                    {known && (
                      <button type="button" disabled={busy} onClick={() => run([sortAs(p, guess)])} aria-label={`Sort ${p.merchant} as ${guess || 'not spending'}`}
                        className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-gh-accent bg-gh-accent/12 px-3 text-[13px] font-semibold text-gh-ink transition-colors duration-150 hover:bg-gh-accent/22 disabled:opacity-50">
                        <span className="inline-flex items-center gap-1.5">{guess || 'Not spending'}<svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8" /></svg></span>
                      </button>
                    )}
                    <select aria-label={`Category for ${p.merchant}`} value="" disabled={busy}
                      onChange={(e) => e.target.value && run([sortAs(p, e.target.value === NONE ? NOT_SPENDING : e.target.value)])}
                      className={`${inputClass} min-w-0 flex-1 cursor-pointer sm:w-40`}>
                      <option value="">{known ? 'Other…' : 'Category…'}</option>
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                      <option value={NONE}>Not spending</option>
                    </select>
                    <button type="button" onClick={() => setEditing(p)} className="min-h-11 shrink-0 cursor-pointer px-1 text-[13px] font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft">Split</button>
                    <button type="button" disabled={busy} onClick={() => run([{ id: p.id, date: p.date, status: 'deleted', parts: [] }])} aria-label={`Delete ${p.merchant}`}
                      className="min-h-11 shrink-0 cursor-pointer px-1 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:text-gh-red disabled:opacity-50">Delete</button>
                  </span>
                </Row>
              )
            })}
          </ul>
          {toSort.length > shown && (
            <div className="mt-3"><GhostButton onClick={() => setShown((n) => n + PAGE)}>Show more ({toSort.length - shown} left)</GhostButton></div>
          )}
        </>
      )}

      {sorted.length > 0 && (
        <div className="mt-4 border-t border-gh-line pt-3">
          <button type="button" onClick={() => setShowSorted((v) => !v)} aria-expanded={showSorted} className="min-h-9 cursor-pointer text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">
            Sorted <span className="gh-num">({sorted.length})</span> <span className="ml-1 tracking-normal text-gh-accent normal-case">{showSorted ? 'Hide' : 'Show'}</span>
          </button>
          {showSorted && (
            <ul className="mt-1 divide-y divide-gh-divider">
              {sorted.map((p) => (
                <Row key={p.id} payment={p}>
                  <span className="flex w-full items-center gap-3 sm:w-auto">
                    <span className="min-w-0 flex-1 text-xs text-gh-soft sm:w-44 sm:flex-none">{sortedText(p)}</span>
                    <button type="button" onClick={() => setEditing(p)} className="min-h-9 shrink-0 cursor-pointer text-xs font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft">Edit</button>
                    <button type="button" disabled={busy} onClick={() => run([{ id: p.id, date: p.date, status: 'to_sort', parts: [] }])} className="gh-quiet min-h-9 shrink-0 cursor-pointer text-xs font-semibold text-gh-muted disabled:opacity-50">Undo</button>
                  </span>
                </Row>
              ))}
            </ul>
          )}
        </div>
      )}

      {deleted.length > 0 && (
        <div className="mt-4 border-t border-gh-line pt-3">
          <button type="button" onClick={() => setShowDeleted((v) => !v)} aria-expanded={showDeleted} className="min-h-9 cursor-pointer text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">
            Deleted <span className="gh-num">({deleted.length})</span> <span className="ml-1 tracking-normal text-gh-accent normal-case">{showDeleted ? 'Hide' : 'Show'}</span>
          </button>
          {showDeleted && (
            <ul className="mt-1 divide-y divide-gh-divider">
              {deleted.map((p) => (
                <Row key={p.id} payment={p}>
                  <button type="button" disabled={busy} onClick={() => run([{ id: p.id, date: p.date, status: 'to_sort', parts: [] }])} className="min-h-9 shrink-0 cursor-pointer text-xs font-semibold text-gh-accent transition-colors duration-150 hover:text-gh-accent-soft disabled:opacity-50">Restore</button>
                </Row>
              ))}
            </ul>
          )}
        </div>
      )}

      <AnimatePresence>
        {editing && <SplitModal key={editing.id} payment={editing} categories={categories} rules={rules} onSave={(c) => onChange([c])} onClose={() => setEditing(null)} />}
      </AnimatePresence>
    </Card>
  )
}
