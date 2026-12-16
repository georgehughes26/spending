import { useCallback, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Panel } from '../components/greyhounds/ui'
import { MainButton, Modal } from '../components/bets/parts'
import { GhostButton, inputClass } from '../components/health/parts'
import ResaleBoard from '../components/ResaleBoard'
import MobileResaleBoard from '../components/MobileResaleBoard'
import ResaleTimeSeriesChart from '../components/ResaleTimeSeriesChart'
import ResaleLogisticsCard from '../components/ResaleLogisticsCard'
import ResaleLogCard from '../components/ResaleLogCard'
import ResaleCostsCard from '../components/ResaleCostsCard'
import { tapScale } from '../components/motion'
import { useAuth } from '../context/AuthContext'
import { useResaleItems } from '../hooks/useResaleItems'
import { useResaleGeneralCosts } from '../hooks/useResaleGeneralCosts'
import { useResaleLog } from '../hooks/useResaleLog'
import { deriveResaleLogistics, deriveResaleSummary, deriveResaleTimeSeries, taxPotAfterSale, taxPotByYear } from '../data/deriveResale'
import { exportResaleToExcel } from '../utils/resaleExport'
import { HOURS_LOG, MILEAGE_LOG } from '../utils/resaleLogs'
import { formatGBP } from '../utils/format'

const BOUGHT_FROM_OPTIONS = ['Vinted', 'eBay', 'Other']

function emptyForm() {
  return { name: '', boughtFrom: '', costPrice: '', targetPrice: '', purchasedDate: new Date().toISOString().slice(0, 10) }
}

// Parcel numbers are auto-generated, not typed in -- the next one is always
// one higher than the highest number handed out so far, so deleting an item
// never causes a later item to reuse its number.
function nextParcelNumber(items) {
  const highest = items.reduce((max, item) => {
    const n = Number.parseInt(item.sku, 10)
    return Number.isFinite(n) && n > max ? n : max
  }, 0)
  return highest + 1
}

function AddItemForm({ items, onAdd, onClose }) {
  const [form, setForm] = useState(emptyForm())
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState(null)
  const parcelNumber = nextParcelNumber(items)

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    setAdding(true)
    setError(null)
    try {
      await onAdd({
        name: form.name.trim(),
        sku: String(parcelNumber),
        bought_from: form.boughtFrom || null,
        cost_price: Number(form.costPrice) || 0,
        target_price: form.targetPrice === '' ? null : Number(form.targetPrice),
        purchased_date: form.purchasedDate,
      })
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setAdding(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
        <input autoFocus value={form.name} onChange={set('name')} placeholder="Item name" aria-label="Item name" className={inputClass} />
        <div className="flex h-11 items-center rounded-lg border border-dashed border-gh-edge px-3 text-sm text-gh-muted">
          <span className="gh-num font-semibold text-gh-ink">#{parcelNumber}</span> <span className="ml-1.5 text-xs">(auto)</span>
        </div>
        <label className="min-w-0">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Purchased date</span>
          <input type="date" value={form.purchasedDate} onChange={set('purchasedDate')} className={inputClass} />
        </label>
        <label className="min-w-0">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Bought from (optional)</span>
          <select value={form.boughtFrom} onChange={set('boughtFrom')} className={`${inputClass} cursor-pointer`}>
            <option value="">—</option>
            {BOUGHT_FROM_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label className="min-w-0">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Cost price</span>
          <div className="flex h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 transition-colors duration-150 focus-within:border-gh-accent">
            <span className="gh-num text-gh-muted">£</span>
            <input type="number" min="0" step="0.01" value={form.costPrice} onChange={set('costPrice')} className="gh-num w-full bg-transparent px-1 text-sm text-gh-ink outline-none" />
          </div>
        </label>
        <label className="min-w-0">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Target sell price (optional)</span>
          <div className="flex h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 transition-colors duration-150 focus-within:border-gh-accent">
            <span className="gh-num text-gh-muted">£</span>
            <input type="number" min="0" step="0.01" value={form.targetPrice} onChange={set('targetPrice')} className="gh-num w-full bg-transparent px-1 text-sm text-gh-ink outline-none" />
          </div>
        </label>
      </div>
      {error && <p className="text-[13px] text-gh-red">{error}</p>}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-gh-line pt-4">
        <MainButton type="submit" disabled={adding || !form.name.trim()}>{adding ? 'Adding…' : 'Add to stock'}</MainButton>
        <GhostButton onClick={onClose}>Cancel</GhostButton>
      </div>
    </form>
  )
}

function AddItemModal({ items, onAdd, onClose }) {
  return (
    <Modal title="Add stock" onClose={onClose}>
      <AddItemForm items={items} onAdd={onAdd} onClose={onClose} />
    </Modal>
  )
}

const pounds = (v) => formatGBP(v, { pence: true })
const longDate = (d) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))

// How this tax year's tax pot was worked out, and anything still owed from
// the year before.
function TaxNote({ year, before }) {
  if (!year) return null
  const how = year.sales === 0
    ? 'No completed sales yet, so nothing to put aside.'
    : year.useCosts
      ? `20% of ${pounds(year.profit)} profit, after taking off your ${pounds(year.costs)} of costs. That's less than using the £1,000 allowance instead (${pounds(year.withAllowance)}).`
      : `20% of ${pounds(year.profit)}, after taking off the £1,000 trading allowance. Your costs are ${pounds(year.costs)}, so the allowance is better until they pass £1,000.`
  return (
    <div className="mt-6 max-w-[80ch] border-t border-gh-divider pt-4 text-[13px] text-gh-muted">
      <p><span className="font-semibold text-gh-ink">Tax pot {year.label}:</span> {how}</p>
      {before?.pot > 0 && <p className="mt-1"><span className="font-semibold text-gh-ink">{before.label}:</span> {pounds(before.pot)}, to pay by {longDate(before.due)}.</p>}
    </div>
  )
}

const signColor = (v) => (v > 0 ? 'text-gh-green' : v < 0 ? 'text-gh-red' : 'text-gh-ink')

// The headline, as the Bet Tracker's: the two profits big, then what made them.
function PerformanceHero({ summary, tax }) {
  const big = [['Gross profit', summary.grossProfit], ['Net profit', summary.netProfit]]
  const stats = [
    ['Sales', formatGBP(summary.totalSales, { pence: true })],
    ['Costs', formatGBP(summary.totalCost, { pence: true })],
    ['Overheads', formatGBP(summary.totalExpenses, { pence: true })],
    ['Pending', formatGBP(summary.pendingSales, { pence: true, showSign: true })],
    ['Tax pot', pounds(tax.year?.pot ?? 0)],
  ]
  return (
    <Panel className="p-5 sm:p-6">
      <h2 className="gh-display text-xl font-semibold">Performance</h2>
      <div className="mt-5 flex flex-wrap gap-x-12 gap-y-5">
        {big.map(([label, value]) => (
          <div key={label}>
            <div className="text-[13px] text-gh-muted">{label}</div>
            <div className={`gh-num mt-1.5 text-[40px] leading-[1.05] font-semibold tracking-[-0.03em] sm:text-[52px] ${signColor(value)}`}>
              {formatGBP(value, { showSign: true })}
            </div>
          </div>
        ))}
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-x-7 gap-y-4 sm:flex sm:flex-wrap">
        {stats.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-gh-muted">{label}</dt>
            <dd className="gh-num mt-1 truncate text-lg font-semibold sm:text-xl">{value}</dd>
          </div>
        ))}
      </dl>
      <TaxNote year={tax.year} before={tax.before} />
    </Panel>
  )
}

export default function ResalePage() {
  const { user } = useAuth()
  const {
    items,
    loading,
    error,
    addItem,
    updateItem,
    deleteItem,
    markSold,
  } = useResaleItems(user?.id)
  const { costs: allGeneralCosts, addCost: addGeneralCost, updateCost: updateGeneralCost, deleteCost: deleteGeneralCost } = useResaleGeneralCosts(user?.id)
  const generalCosts = useMemo(() => allGeneralCosts.filter((c) => c.kind !== 'expense'), [allGeneralCosts])
  const generalExpenses = useMemo(() => allGeneralCosts.filter((c) => c.kind === 'expense'), [allGeneralCosts])
  const mileageLog = useResaleLog(user?.id, MILEAGE_LOG.table, MILEAGE_LOG.dateField)
  const hoursLog = useResaleLog(user?.id, HOURS_LOG.table, HOURS_LOG.dateField)
  const mileage = mileageLog.entries
  const hours = hoursLog.entries
  const [granularity, setGranularity] = useState('week')
  const [addingItem, setAddingItem] = useState(false)
  // Per-device display preference, not real data -- fine to lose on a
  // cleared browser, so localStorage (not a DB column) is enough.
  const [hideCompleted, setHideCompleted] = useState(() => {
    try {
      return localStorage.getItem('resale_hide_completed') === '1'
    } catch {
      return false
    }
  })
  const toggleHideCompleted = () => {
    setHideCompleted((prev) => {
      const next = !prev
      try {
        localStorage.setItem('resale_hide_completed', next ? '1' : '0')
      } catch {}
      return next
    })
  }

  const summary = useMemo(
    () => deriveResaleSummary(items, generalCosts, generalExpenses, mileage),
    [items, generalCosts, generalExpenses, mileage],
  )
  // This tax year's pot, and last year's if there was one.
  const tax = useMemo(() => {
    const years = taxPotByYear(items, generalCosts, generalExpenses, mileage)
    const today = new Date().toISOString().slice(0, 10)
    const current = Number(today.slice(0, 4)) - (today.slice(5, 10) >= '04-06' ? 0 : 1)
    return { year: years.find((y) => y.start === current) ?? null, before: years.find((y) => y.start === current - 1) ?? null }
  }, [items, generalCosts, generalExpenses, mileage])
  // For the sold and completed pop-ups: what a sale adds to the tax pot.
  const taxPreview = useCallback(
    (item, price, date) => taxPotAfterSale({ items, generalCosts, generalExpenses, mileage }, item, price, date),
    [items, generalCosts, generalExpenses, mileage],
  )
  const timeSeries = useMemo(() => deriveResaleTimeSeries(items, generalCosts, granularity), [items, generalCosts, granularity])
  const logistics = useMemo(() => deriveResaleLogistics(items, generalCosts), [items, generalCosts])
  const initialLoading = loading && items.length === 0

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-24 sm:px-6">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-[1_1_320px]">
          <h2 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Reselling</h2>
          <p className="mt-1.5 text-gh-muted">
            Track stock from purchase through to payout, and see how you're performing.
          </p>
        </div>
        <GhostButton
          onClick={() => exportResaleToExcel({ items, directCosts: generalCosts, overheads: generalExpenses, mileage, hours })}
          disabled={items.length === 0 && allGeneralCosts.length === 0 && mileage.length === 0 && hours.length === 0}
        >
          Export to Excel
        </GhostButton>
      </div>

      {error && (
        <p className="rounded-xl border border-gh-red/30 bg-gh-red/10 px-4 py-3 text-[13px] text-gh-red">
          Couldn't load your stock: {error}
        </p>
      )}

      {initialLoading ? (
        <p className="text-sm text-gh-muted">Loading your stock…</p>
      ) : (
        <>
          <PerformanceHero summary={summary} tax={tax} />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              <ResaleTimeSeriesChart data={timeSeries} granularity={granularity} onGranularityChange={setGranularity} />
            </div>
            <ResaleLogisticsCard logistics={logistics} />
          </div>

          {items.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-gh-edge bg-gh-panel p-8 text-center text-sm text-gh-muted">
              No stock added yet. Tap the + button to add your first item.
            </p>
          ) : (
            <>
              {/* Drag-and-drop kanban on desktop, where there's room and a
                  mouse; tap-to-filter + tap-to-move list on mobile, where
                  dragging between narrow columns is too fiddly. */}
              <div className="hidden lg:block">
                <ResaleBoard
                  items={items}
                  onUpdate={updateItem}
                  onDelete={deleteItem}
                  onMarkSold={markSold}
                  hideCompleted={hideCompleted}
                  onToggleHideCompleted={toggleHideCompleted}
                  taxPreview={taxPreview}
                />
              </div>
              <div className="lg:hidden">
                <MobileResaleBoard
                  items={items}
                  onUpdate={updateItem}
                  onDelete={deleteItem}
                  onMarkSold={markSold}
                  hideCompleted={hideCompleted}
                  onToggleHideCompleted={toggleHideCompleted}
                  taxPreview={taxPreview}
                />
              </div>
            </>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ResaleCostsCard kind="cost" costs={generalCosts} onAdd={addGeneralCost} onUpdate={updateGeneralCost} onDelete={deleteGeneralCost} />
            <ResaleCostsCard kind="expense" costs={generalExpenses} onAdd={addGeneralCost} onUpdate={updateGeneralCost} onDelete={deleteGeneralCost} />
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <ResaleLogCard config={MILEAGE_LOG} log={mileageLog} />
            <ResaleLogCard config={HOURS_LOG} log={hoursLog} />
          </div>
        </>
      )}

      <motion.button
        {...tapScale}
        type="button"
        onClick={() => setAddingItem(true)}
        className="fixed bottom-24 right-4 z-30 flex h-14 cursor-pointer items-center justify-center gap-2 rounded-full bg-gh-accent px-4 text-sm font-semibold text-gh-page shadow-[0_10px_28px_-8px_rgb(142_162_255/0.55)] transition-colors duration-150 hover:bg-[#A9B8FF] sm:pl-4 sm:pr-5 lg:bottom-6 lg:right-6"
        aria-label="Add stock"
      >
        <svg viewBox="0 0 20 20" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M10 4v12M4 10h12" /></svg>
        <span className="hidden sm:inline">Add Stock</span>
      </motion.button>

      <AnimatePresence>
        {addingItem && (
          <AddItemModal items={items} onAdd={addItem} onClose={() => setAddingItem(false)} />
        )}
      </AnimatePresence>
    </div>
  )
}
