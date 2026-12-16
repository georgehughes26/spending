import { formatGBP } from '../utils/format'

const pounds = (v) => formatGBP(v, { pence: true })

// On the sold and completed pop-ups: how much to put in the tax pot for this
// sale, and what the pot should hold once it's completed. `pending` is for a
// sale that's agreed but not completed yet.
export default function TaxPotNote({ preview, pending = false }) {
  if (!preview) return null
  const { label, add, after } = preview
  return (
    <div className="mb-5 rounded-[10px] border border-gh-line bg-gh-inset px-3.5 py-3 text-[13px] text-gh-muted">
      {add > 0 ? (
        <p>
          {pending ? 'Once it completes, put ' : 'Put '}
          <span className="gh-num font-semibold text-gh-ink">{pounds(add)}</span> in your tax pot.
        </p>
      ) : (
        <p>Nothing to put in your tax pot for this one. It's still covered by your costs or the £1,000 allowance.</p>
      )}
      <p className="mt-1">
        Your tax pot should {pending ? 'then' : 'now'} hold <span className="gh-num font-semibold text-gh-ink">{pounds(after)}</span> for {label}.
        {add > 0 && ' If it already has that much (buying stock lowers it), you don\'t need to add more.'}
      </p>
    </div>
  )
}
