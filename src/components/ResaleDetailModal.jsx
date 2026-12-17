import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { tapScale } from './motion'
import { GhostButton, inputClass, MainButton } from './health/parts'
import { itemAllInCost, itemPendingProfit, itemPotentialProfit, itemProfit } from '../data/deriveResale'
import { COLUMNS, itemColumn } from '../utils/resaleStages'
import { formatDDMM, formatGBP, formatMonthYear } from '../utils/format'

// As the board's stage colours (ResaleCard's STAGE_META), in the Greyhounds page's pills.
const STATUS_STYLES = {
  purchased: 'bg-gh-hover text-gh-muted',
  listed: 'bg-gh-amber/12 text-gh-amber',
  sold: 'bg-gh-ink/12 text-gh-ink',
  completed: 'bg-gh-green/12 text-gh-green',
}
const STATUS_LABELS = { purchased: 'Purchased', listed: 'Listed', sold: 'Sold', completed: 'Completed' }
const SHIPPING_COMPANIES = ['Evri', 'InPost', 'Royal Mail']
const BOUGHT_FROM_OPTIONS = ['Vinted', 'eBay', 'Other']
const SOLD_ON_OPTIONS = ['Vinted', 'eBay', 'Website', 'Other']

export default function ResaleDetailModal({ item, onClose, onUpdate, onDelete, onMoveToStage }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(item.name)
  const [sku, setSku] = useState(item.sku ?? '')
  const [shippingOut, setShippingOut] = useState(item.shipping_out ?? '')
  const [boughtFrom, setBoughtFrom] = useState(item.bought_from ?? '')
  const [purchasedDate, setPurchasedDate] = useState(item.purchased_date ?? '')
  const [costPrice, setCostPrice] = useState(item.cost_price)
  const [targetPrice, setTargetPrice] = useState(item.target_price ?? '')
  const [notes, setNotes] = useState(item.notes ?? '')
  const [soldPrice, setSoldPrice] = useState(item.sold_price ?? '')
  const [completedDate, setCompletedDate] = useState(item.sold_date ?? '')
  const [soldOn, setSoldOn] = useState(item.sold_on ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const allInCost = itemAllInCost(item)
  const profit = itemProfit(item)
  const pendingProfit = itemPendingProfit(item)
  const potentialProfit = itemPotentialProfit(item)
  const estimatedProfit = pendingProfit ?? potentialProfit

  const run = async (fn) => {
    setSaving(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const isSoldOrCompleted = item.status === 'sold' || item.status === 'completed'

  const handleSaveEdit = () =>
    run(async () => {
      await onUpdate(item.id, {
        name,
        sku: sku.trim() || null,
        bought_from: boughtFrom || null,
        purchased_date: purchasedDate || null,
        cost_price: Number(costPrice) || 0,
        target_price: targetPrice === '' ? null : Number(targetPrice),
        notes: notes.trim() || null,
        ...(isSoldOrCompleted
          ? { sold_price: Number(soldPrice) || 0, shipping_out: shippingOut || null, sold_on: soldOn || null }
          : {}),
        ...(item.status === 'completed' ? { sold_date: completedDate || null } : {}),
      })
      setEditing(false)
    })

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-40 flex items-end justify-center bg-[rgb(4_7_15/0.74)] p-0 sm:items-center sm:p-6"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      >
        <motion.div
          className="max-h-[88svh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-gh-line bg-gh-panel p-5 shadow-[0_24px_60px_-16px_rgb(0_0_0/0.8)] sm:rounded-2xl sm:p-6"
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="gh-display text-[26px] leading-none font-extrabold">{item.name}</h3>
              <span className={`rounded-full px-2.5 py-[5px] text-xs font-semibold ${STATUS_STYLES[item.status]}`}>
                {STATUS_LABELS[item.status]}
              </span>
            </div>
            <motion.button {...tapScale} type="button" onClick={onClose} className="cursor-pointer rounded-lg p-1.5 text-gh-muted hover:bg-gh-hover" aria-label="Close">
              <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M5 5l10 10M15 5 5 15" /></svg>
            </motion.button>
          </div>

          {!editing && onMoveToStage && (
            <div className="mb-4">
              <div className="mb-2 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">Move to</div>
              <div className="flex flex-wrap gap-2">
                {COLUMNS.filter((col) => col.status !== itemColumn(item)).map((col) => (
                  <motion.button
                    key={col.status}
                    {...tapScale}
                    type="button"
                    onClick={() => onMoveToStage(item, col.status)}
                    className="gh-quiet min-h-10 cursor-pointer rounded-lg border border-gh-edge px-3 text-[13px] font-semibold text-gh-muted transition-colors duration-150 hover:border-gh-accent"
                  >
                    {col.label}
                  </motion.button>
                ))}
              </div>
            </div>
          )}

          {error && <p className="mb-3 text-[13px] text-gh-red">{error}</p>}

          {editing ? (
            <div className="mb-4 flex flex-col gap-3">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Item name" aria-label="Item name" className={inputClass} />
              <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="# (optional)" aria-label="Parcel number" className={`${inputClass} gh-num`} />
              <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
                <label className="min-w-0">
                  <span className="mb-1.5 block text-[13px] text-gh-muted">Cost price</span>
                  <input type="number" min="0" step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className={`${inputClass} gh-num`} />
                </label>
                <label className="min-w-0">
                  <span className="mb-1.5 block text-[13px] text-gh-muted">Target sell price</span>
                  <input type="number" min="0" step="0.01" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} className={`${inputClass} gh-num`} />
                </label>
                <label className="min-w-0">
                  <span className="mb-1.5 block text-[13px] text-gh-muted">Bought from</span>
                  <select value={boughtFrom} onChange={(e) => setBoughtFrom(e.target.value)} className={inputClass}>
                    <option value="">—</option>
                    {BOUGHT_FROM_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
                <label className="min-w-0">
                  <span className="mb-1.5 block text-[13px] text-gh-muted">Purchased date</span>
                  <input type="date" value={purchasedDate} onChange={(e) => setPurchasedDate(e.target.value)} className={inputClass} />
                </label>
                {isSoldOrCompleted && (
                  <>
                    <label className="min-w-0">
                      <span className="mb-1.5 block text-[13px] text-gh-muted">Sold price</span>
                      <input type="number" min="0" step="0.01" value={soldPrice} onChange={(e) => setSoldPrice(e.target.value)} className={`${inputClass} gh-num`} />
                    </label>
                    <label className="min-w-0">
                      <span className="mb-1.5 block text-[13px] text-gh-muted">Sold on</span>
                      <select value={soldOn} onChange={(e) => setSoldOn(e.target.value)} className={inputClass}>
                        <option value="">—</option>
                        {SOLD_ON_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </label>
                    <label className="min-w-0">
                      <span className="mb-1.5 block text-[13px] text-gh-muted">Shipping out</span>
                      <select value={shippingOut} onChange={(e) => setShippingOut(e.target.value)} className={inputClass}>
                        <option value="">—</option>
                        {SHIPPING_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </label>
                  </>
                )}
                {item.status === 'completed' && (
                  <label className="min-w-0">
                    <span className="mb-1.5 block text-[13px] text-gh-muted">Completed date</span>
                    <input type="date" value={completedDate} onChange={(e) => setCompletedDate(e.target.value)} className={inputClass} />
                  </label>
                )}
              </div>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes (optional)"
                rows={2}
                className="w-full rounded-lg border border-gh-edge bg-gh-field px-3 py-2 text-sm text-gh-ink outline-none transition-colors duration-150 focus:border-gh-accent"
              />
              <div className="flex items-center gap-2.5">
                <MainButton onClick={handleSaveEdit} disabled={saving}>Save</MainButton>
                <GhostButton onClick={() => setEditing(false)}>Cancel</GhostButton>
              </div>
            </div>
          ) : (
            <div className="mb-5 grid grid-cols-2 gap-x-3 gap-y-4 text-sm sm:grid-cols-4">
              <div>
                <div className="text-xs text-gh-muted">Cost price</div>
                <div className="gh-num mt-1 font-semibold">{formatGBP(item.cost_price, { pence: true })}</div>
              </div>
              <div>
                <div className="text-xs text-gh-muted">Target price</div>
                <div className="gh-num mt-1 font-semibold">{item.target_price != null ? formatGBP(item.target_price, { pence: true }) : '—'}</div>
              </div>
              <div>
                <div className="text-xs text-gh-muted">Sold price</div>
                <div className="gh-num mt-1 font-semibold">{item.sold_price != null ? formatGBP(item.sold_price, { pence: true }) : '—'}</div>
              </div>
              <div>
                <div className="text-xs text-gh-muted">All-in cost</div>
                <div className="gh-num mt-1 font-semibold">{formatGBP(allInCost, { pence: true })}</div>
              </div>
              {item.bought_from && (
                <div>
                  <div className="text-xs text-gh-muted">Bought from</div>
                  <div className="mt-1 font-semibold">{item.bought_from}</div>
                </div>
              )}
              {item.sold_on && (
                <div>
                  <div className="text-xs text-gh-muted">Sold on</div>
                  <div className="mt-1 font-semibold">{item.sold_on}</div>
                </div>
              )}
              {item.shipping_out && (
                <div>
                  <div className="text-xs text-gh-muted">Shipping out</div>
                  <div className="mt-1 font-semibold">{item.shipping_out}</div>
                </div>
              )}
              {(profit != null || estimatedProfit != null) && (
                <div>
                  <div className="text-xs text-gh-muted">{profit != null ? 'Profit' : 'Est. profit'}</div>
                  <div className={`gh-num mt-1 font-semibold ${(profit ?? estimatedProfit) >= 0 ? 'text-gh-green' : 'text-gh-red'}`}>
                    {formatGBP(profit ?? estimatedProfit, { pence: true, showSign: true })}
                  </div>
                </div>
              )}
              {item.notes && <div className="col-span-2 text-[13px] text-gh-muted sm:col-span-4">{item.notes}</div>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-gh-line pt-4">
            {item.status === 'completed' && (
              <span className="text-xs text-gh-muted">
                Completed {item.sold_date ? formatMonthYear(item.sold_date) : ''}
              </span>
            )}
            {!editing && (
              <motion.button {...tapScale} type="button" onClick={() => setEditing(true)} className="min-h-10 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-accent transition-colors duration-150 hover:bg-gh-accent/10">
                Edit
              </motion.button>
            )}
            <motion.button
              {...tapScale}
              type="button"
              onClick={() => {
                if (window.confirm(`Delete "${item.name}"? This can't be undone.`)) {
                  onDelete(item.id)
                  onClose()
                }
              }}
              className="min-h-10 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-red transition-colors duration-150 hover:bg-gh-red/10"
            >
              Delete
            </motion.button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}
