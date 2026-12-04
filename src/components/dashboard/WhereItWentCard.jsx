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
        <Link to={toSortLink} className="mb-4 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-neon-yellow/40 bg-neon-yellow/10 px-3 text-sm font-medium text-neon-yellow hover:bg-neon-yellow/15">
          {toSort} payment{toSort === 1 ? '' : 's'} to sort <span aria-hidden="true">→</span>
        </Link>
      )}
      {where.sortedCount === 0 ? (
        <Note>Sort your payments on Data Entry to see your top shops and biggest payments here.</Note>
      ) : (
        <>
          <h3 className="mb-2 text-sm font-semibold text-zinc-100">Top shops</h3>
          <ul className="mb-5 flex flex-col gap-2.5">
            {where.shops.map((s) => (
              <li key={s.name} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-zinc-200">{s.name} <span className="text-xs text-zinc-400">×{s.count}</span></span>
                  <span className="shrink-0 font-semibold text-zinc-100 tabular-nums">{money(s.total)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-white/5"><div className="h-full rounded-full bg-neon-green" style={{ width: `${(s.total / top) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
          <h3 className="mb-1 text-sm font-semibold text-zinc-100">Biggest payments</h3>
          <ul className="divide-y divide-white/10">
            {where.biggest.map((p) => (
              <li key={p.id ?? `${p.merchant}-${p.paid_at}`} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-zinc-200">{p.merchant}</span>
                  <span className="block text-xs text-zinc-400">{paidWhen(p)}</span>
                </span>
                <span className="shrink-0 font-semibold text-zinc-100 tabular-nums">{money(p.counted)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}
