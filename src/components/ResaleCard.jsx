import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { itemAllInCost, itemProfit, itemPendingProfit, itemPotentialProfit } from '../data/deriveResale'
import { formatDDMM, formatGBP } from '../utils/format'

const COURIER_INITIAL = { Evri: 'E', InPost: 'I', 'Royal Mail': 'R' }

// One colour per stage, on its board column and tab: grey while bought, amber while listed, periwinkle once sold and
// green when the money's in.
export const STAGE_META = {
  purchased: { label: 'Purchased', box: 'bg-[#5B6275]' },
  listed: { label: 'Listed', box: 'bg-gh-amber' },
  sold: { label: 'Sold', box: 'bg-gh-accent' },
  completed: { label: 'Completed', box: 'bg-gh-green' },
}

// Pure presentation, no drag hooks -- shared by the draggable card in the
// column and the DragOverlay clone that follows the cursor while dragging.
export function ResaleCardVisual({ item, dragging = false }) {
  const profit = itemProfit(item)
  const pendingProfit = itemPendingProfit(item)
  const potentialProfit = itemPotentialProfit(item)
  const allInCost = itemAllInCost(item)
  const stage = item.status
  const completed = stage === 'completed'
  const dateLabel = { purchased: item.purchased_date, listed: item.listed_date, completed: item.sold_date }[item.status]

  return (
    <div
      className={`group rounded-xl border p-3 text-left transition-colors duration-150 ${
        dragging ? 'rotate-2 cursor-grabbing border-gh-edge bg-gh-hover shadow-[0_18px_40px_-12px_rgb(0_0_0/0.8)]' : 'cursor-grab hover:border-gh-edge hover:bg-gh-hover active:cursor-grabbing'
      } ${
        completed && !dragging
          ? 'border-gh-divider bg-transparent opacity-60'
          : 'border-gh-line bg-gh-inset'
      }`}
    >
      <div className="mb-1.5 flex items-start justify-between gap-2">
        <span className="text-sm leading-tight font-semibold">{item.name}</span>
        <span className="gh-num shrink-0 text-[11px] font-semibold text-gh-faint">#{item.sku}</span>
      </div>

      <div className="mb-2 text-xs text-gh-muted">
        {item.status === 'sold' && item.sold_price != null
          ? `Sold for ${formatGBP(item.sold_price, { pence: true })} · awaiting completion`
          : dateLabel ? formatDDMM(dateLabel) : null}
        {(item.status === 'purchased' || item.status === 'listed') && item.target_price != null && ` · target ${formatGBP(item.target_price, { pence: true })}`}
      </div>

      <div className="flex items-end justify-between">
        <div className="gh-num text-[13px] font-semibold text-gh-soft">
          {formatGBP(allInCost, { pence: true })}
        </div>
        {profit != null && (
          <span className={`gh-num text-[13px] font-semibold ${profit >= 0 ? 'text-gh-green' : 'text-gh-red'}`}>
            {formatGBP(profit, { pence: true, showSign: true })}
          </span>
        )}
        {profit == null && (pendingProfit ?? potentialProfit) != null && (
          <span className="gh-num text-xs font-medium text-gh-green/80">
            est. {formatGBP(pendingProfit ?? potentialProfit, { pence: true, showSign: true })}
          </span>
        )}
      </div>

      {(item.status === 'sold' || item.shipping_out) && (
        <div className="mt-2 flex items-center gap-1.5">
          {item.status === 'sold' && (
            <span className="text-[11px] font-medium text-gh-muted">{STAGE_META[stage]?.label}</span>
          )}
          {item.shipping_out && (
            <span className="ml-auto flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold bg-gh-line text-gh-muted">
              {COURIER_INITIAL[item.shipping_out] ?? '?'}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export default function ResaleCard({ item, onOpen }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.id,
    data: { status: item.status },
  })

  const style = {
    transform: CSS.Translate.toString(transform),
    opacity: isDragging ? 0 : 1,
  }

  return (
    <div ref={setNodeRef} style={style} {...listeners} {...attributes} onClick={() => onOpen(item)} className="touch-none">
      <ResaleCardVisual item={item} />
    </div>
  )
}
