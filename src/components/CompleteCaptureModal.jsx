import { useState } from 'react'
import TaxPotNote from './TaxPotNote'
import { GhostButton, inputClass, MainButton, Modal } from './health/parts'

// Captures the date an item actually completed (paid + shipped, fully
// wrapped up) -- stored in sold_date, which now means "completed date"
// rather than "the day it was marked sold".
export default function CompleteCaptureModal({ item, onCancel, onConfirm, taxPreview }) {
  const [completedDate, setCompletedDate] = useState(item.sold_date || new Date().toISOString().slice(0, 10))
  const salePrice = Number(item.sold_price) || 0

  return (
    <Modal title="All done!" onClose={onCancel}>
      <p className="-mt-3 mb-4 text-[13px] text-gh-muted">{item.name} — when did it complete?</p>
      <label className={`${salePrice > 0 ? 'mb-2' : 'mb-5'} block`}>
        <span className="mb-1.5 block text-[13px] text-gh-muted">Completed date</span>
        <input type="date" autoFocus value={completedDate} onChange={(e) => setCompletedDate(e.target.value)} className={inputClass} />
      </label>
      {salePrice > 0 && taxPreview && completedDate && <TaxPotNote preview={taxPreview(item, salePrice, completedDate)} />}
      <div className="flex items-center gap-2.5 border-t border-gh-line pt-4">
        <MainButton onClick={() => onConfirm(completedDate)}>Mark completed</MainButton>
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
      </div>
    </Modal>
  )
}
