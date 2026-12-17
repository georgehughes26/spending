import { Link } from 'react-router-dom'
import Card from '../Card'
import { Note } from '../health/parts'
import { paidWhen } from '../../lib/payments/sorting'
import { formatGBP } from '../../utils/format'

const money = (v) => formatGBP(v, { pence: true })

// Biggest shops and payments this pay month, from your sorted payments.
export default function WhereItWentCard({ where, toSort, toSortLink = '/entry' }) {
  const top = where.shops[0]?.total || 1
  return (
    <Card title="Where it went" className="h-full">
      {toSort > 0 && (
        <Link to={toSortLink} className="mb-4 flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-gh-amber/35 bg-gh-amber/10 px-3 text-sm font-semibold text-gh-amber transition-colors duration-150 hover:bg-gh-amber/15">
          {toSort} payment{toSort === 1 ? '' : 's'} to sort <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
        </Link>
      )}
      {where.sortedCount === 0 ? (
        <Note>Sort your payments on Data Entry to see your top shops and biggest payments here.</Note>
      ) : (
        <>
          <h3 className="mb-2.5 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">Top shops</h3>
          <ul className="mb-5 flex flex-col gap-2.5">
            {where.shops.map((s) => (
              <li key={s.name} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-gh-soft">{s.name} <span className="gh-num text-xs text-gh-faint">×{s.count}</span></span>
                  <span className="gh-num shrink-0 font-semibold text-gh-ink">{money(s.total)}</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-[3px] bg-gh-line"><div className="h-full rounded-[3px] bg-gh-accent" style={{ width: `${(s.total / top) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
          <h3 className="mb-1 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">Biggest payments</h3>
          <ul className="divide-y divide-gh-divider">
            {where.biggest.map((p) => (
              <li key={p.id ?? `${p.merchant}-${p.paid_at}`} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-gh-soft">{p.merchant}</span>
                  <span className="block text-xs text-gh-faint">{paidWhen(p)}</span>
                </span>
                <span className="gh-num shrink-0 font-semibold text-gh-ink">{money(p.counted)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}
