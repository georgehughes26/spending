import { useState } from 'react'
import { ResaleCardVisual, STAGE_META } from './ResaleCard'
import ResaleDetailModal from './ResaleDetailModal'
import SoldCaptureModal from './SoldCaptureModal'
import CompleteCaptureModal from './CompleteCaptureModal'
import { GhostButton } from './health/parts'
import { itemAllInCost } from '../data/deriveResale'
import { COLUMNS, fireConfetti, itemColumn, resolveMove, sortForColumn } from '../utils/resaleStages'
import { formatGBP } from '../utils/format'

function StageTab({ status, label, count, active, onClick }) {
  const box = STAGE_META[status]?.box ?? STAGE_META.purchased.box
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150 ${
        active ? 'border-[#3A4664] bg-gh-divider text-gh-ink' : 'gh-quiet border-gh-line text-gh-muted'
      }`}
    >
      <span className={`h-2.5 w-2.5 rounded-[3px] ${box}`} aria-hidden="true" />
      {label}
      <span className="gh-num rounded-full bg-gh-hover px-1.5 text-xs text-gh-soft">{count}</span>
    </button>
  )
}

// Drag-and-drop needs precision that's hard to get right with a thumb --
// this is a tap-to-open, button-to-move alternative for mobile: pick a
// stage tab to filter the list, tap a card, then use the "Move to" buttons
// in the detail modal instead of dragging.
export default function MobileResaleBoard({ items, onUpdate, onDelete, onMarkSold, hideCompleted, onToggleHideCompleted, taxPreview }) {
  const [activeStage, setActiveStage] = useState('purchased')
  const [openItem, setOpenItem] = useState(null)
  const [pendingSale, setPendingSale] = useState(null)
  const [pendingComplete, setPendingComplete] = useState(null)

  const applyMove = (item, toColumn) => {
    const move = resolveMove(item, toColumn)
    if (!move) return
    if (move.type === 'needs-sale') {
      setPendingSale(item)
      return
    }
    if (move.type === 'needs-completion') {
      setPendingComplete(item)
      return
    }
    onUpdate(item.id, move.fields)
    if (move.celebrate) fireConfetti()
  }

  const handleMoveToStage = (item, toColumn) => {
    applyMove(item, toColumn)
    setOpenItem(null)
  }

  const confirmSale = async (price, shippingOut, soldOn) => {
    await onMarkSold(pendingSale.id, price, shippingOut, soldOn)
    setPendingSale(null)
    fireConfetti()
  }

  const confirmComplete = async (date) => {
    await onUpdate(pendingComplete.id, { status: 'completed', sold_date: date })
    setPendingComplete(null)
    fireConfetti()
  }

  // "Tied up" is money spent on stock that hasn't come back out as a
  // completed sale yet -- Completed items are a done deal, their cost has
  // already been recovered, so they don't belong in this figure.
  const activeItems = items.filter((i) => i.status !== 'completed')
  const totalValue = activeItems.reduce((t, i) => t + itemAllInCost(i), 0)
  const visibleColumns = hideCompleted ? COLUMNS.filter((c) => c.status !== 'completed') : COLUMNS
  const effectiveStage = visibleColumns.some((c) => c.status === activeStage) ? activeStage : visibleColumns[0]?.status

  const counts = Object.fromEntries(COLUMNS.map((c) => [c.status, 0]))
  for (const item of items) counts[itemColumn(item)] = (counts[itemColumn(item)] ?? 0) + 1

  const visibleItems = sortForColumn(items.filter((i) => itemColumn(i) === effectiveStage), effectiveStage)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-gh-muted">
        <span>Tap a card to move it</span>
        <div className="flex items-center gap-3">
          <span className="font-semibold text-gh-soft">
            <span className="gh-num">{activeItems.length}</span> in progress · <span className="gh-num">{formatGBP(totalValue, { pence: true })}</span> tied up
          </span>
          <GhostButton className="min-h-9" onClick={onToggleHideCompleted}>
            {hideCompleted ? 'Show completed' : 'Hide completed'}
          </GhostButton>
        </div>
      </div>

      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {visibleColumns.map((col) => (
          <StageTab
            key={col.status}
            status={col.status}
            label={col.label}
            count={counts[col.status]}
            active={effectiveStage === col.status}
            onClick={() => setActiveStage(col.status)}
          />
        ))}
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-gh-line bg-gh-panel p-3">
        {visibleItems.map((item) => (
          <button key={item.id} type="button" onClick={() => setOpenItem(item)} className="cursor-pointer text-left">
            <ResaleCardVisual item={item} />
          </button>
        ))}
        {visibleItems.length === 0 && (
          <div className="rounded-xl border border-dashed border-gh-edge p-6 text-center text-sm text-gh-faint">
            Nothing here yet.
          </div>
        )}
      </div>

      {openItem && (
        <ResaleDetailModal
          item={items.find((i) => i.id === openItem.id) ?? openItem}
          onClose={() => setOpenItem(null)}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onMoveToStage={handleMoveToStage}
        />
      )}

      {pendingSale && (
        <SoldCaptureModal item={pendingSale} onCancel={() => setPendingSale(null)} onConfirm={confirmSale} taxPreview={taxPreview} />
      )}

      {pendingComplete && (
        <CompleteCaptureModal item={pendingComplete} onCancel={() => setPendingComplete(null)} onConfirm={confirmComplete} taxPreview={taxPreview} />
      )}
    </div>
  )
}
