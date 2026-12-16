import { useState } from 'react'
import TaxPotNote from './TaxPotNote'
import { GhostButton, inputClass, MainButton, Modal } from './health/parts'

const SHIPPING_COMPANIES = ['Evri', 'InPost', 'Royal Mail']
const SOLD_ON_OPTIONS = ['Vinted', 'eBay', 'Website', 'Other']

export default function SoldCaptureModal({ item, onCancel, onConfirm, taxPreview }) {
  const [soldPrice, setSoldPrice] = useState(item.target_price ?? item.cost_price ?? '')
  const [soldOn, setSoldOn] = useState('')
  const [shippingOut, setShippingOut] = useState('')

  return (
    <Modal title="Sold it! 🎉" onClose={onCancel}>
      <p className="-mt-3 mb-4 text-[13px] text-gh-muted">{item.name} — how much for?</p>
      <div className={`${Number(soldPrice) > 0 ? 'mb-2' : 'mb-4'} flex h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 transition-colors duration-150 focus-within:border-gh-accent`}>
        <span className="gh-num text-gh-muted">£</span>
        <input
          type="number"
          min="0"
          step="0.01"
          autoFocus
          aria-label="Sold for"
          value={soldPrice}
          onChange={(e) => setSoldPrice(e.target.value)}
          className="gh-num w-full bg-transparent px-1 text-sm text-gh-ink outline-none"
        />
      </div>
      {Number(soldPrice) > 0 && taxPreview && (
        <TaxPotNote pending preview={taxPreview(item, Number(soldPrice), new Date().toISOString().slice(0, 10))} />
      )}
      <label className="mb-4 block">
        <span className="mb-1.5 block text-[13px] text-gh-muted">Sold on (optional)</span>
        <select value={soldOn} onChange={(e) => setSoldOn(e.target.value)} className={`${inputClass} cursor-pointer`}>
          <option value="">—</option>
          {SOLD_ON_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
      <label className="mb-5 block">
        <span className="mb-1.5 block text-[13px] text-gh-muted">Shipping out (optional)</span>
        <select value={shippingOut} onChange={(e) => setShippingOut(e.target.value)} className={`${inputClass} cursor-pointer`}>
          <option value="">—</option>
          {SHIPPING_COMPANIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <div className="flex items-center gap-2.5 border-t border-gh-line pt-4">
        <MainButton onClick={() => onConfirm(Number(soldPrice) || 0, shippingOut, soldOn)}>Confirm sale</MainButton>
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
      </div>
    </Modal>
  )
}
