import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Card from '../Card'
import { GhostButton, Note, Strong, inputClass } from '../health/parts'
import { usePaymentHistory } from '../../hooks/usePaymentHistory'
import { historyMonths, paymentHistory, periodFor } from '../../lib/money/insights'
import { countedOf, paidTime } from '../../lib/payments/sorting'
import { dayMonth, weekday } from '../../lib/health/dates'
import { formatGBP } from '../../utils/format'
import { monthLong } from './format'

// Money spent shows as "£12.50", money back as "+£10.00" in green.
const money = (v) => formatGBP(Math.abs(Number(v) || 0), { pence: true })
const signed = (v) => (Number(v) < 0 ? `+${money(v)}` : money(v))
const tint = (v) => (Number(v) < 0 ? 'text-neon-green' : 'text-zinc-100')
const SOURCES = { monzo: 'Monzo', t212_card: 'Trading 212' }
const DAYS = 10

// What a payment was sorted as: "Groceries", "Groceries £30.00, Home £5.00",
// "Not spending" or "To sort".
function sortedAs(p) {
  if (p.status === 'to_sort') return <span className="text-neon-yellow">To sort</span>
  if (p.status === 'ignored') return 'Not spending'
  const parts = p.parts ?? []
  const text = parts.map((part) => (parts.length > 1 ? `${part.category} ${money(part.amount)}` : part.category)).join(', ')
  const left = Math.abs(Number(p.amount)) - Math.abs(countedOf(p))
  return text + (left > 0.004 ? ` · ${money(left)} not counted` : '')
}

function PaymentRow({ payment: p, partOnly }) {
  // Looking at one category: a split payment shows just that category's share.
  const amount = partOnly && p.status === 'sorted' ? p.counts : p.amount
  const whole = partOnly && Math.abs(amount - Number(p.amount)) > 0.004
  return (
    <li className="flex items-start gap-3 py-2.5 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-zinc-100">{p.merchant}</span>
        <span className="block text-xs text-zinc-400">
          {[paidTime(p), SOURCES[p.source]].filter(Boolean).join(' · ')} · {sortedAs(p)}
          {whole ? ` · ${money(p.amount)} in all` : ''}
          {p.note ? ` · ${p.note}` : ''}
        </span>
      </span>
      <span className={`shrink-0 font-semibold tabular-nums ${tint(amount)}`}>{signed(amount)}</span>
    </li>
  )
}

// Shows 10 days at a time. Starts again from the top when the month or
// what's shown changes, because it's given a new key.
function Days({ days, partOnly }) {
  const [count, setCount] = useState(DAYS)
  return (
    <>
      {days.slice(0, count).map((day) => (
        <section key={day.date} className="mt-4 border-t-2 border-white/25 pt-3 first-of-type:mt-0 first-of-type:border-t-0 first-of-type:pt-0">
          <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-zinc-100">
            {weekday(day.date)} {dayMonth(day.date)}
            <span className="font-normal text-zinc-400">{day.payments.length} payment{day.payments.length === 1 ? '' : 's'}</span>
            {day.total !== 0 && <span className={`tabular-nums ${tint(day.total)}`}>{signed(day.total)}</span>}
          </h3>
          <ul className="mt-1 divide-y divide-white/10">
            {day.payments.map((p) => <PaymentRow key={p.id} payment={p} partOnly={partOnly} />)}
          </ul>
        </section>
      ))}
      {count < days.length && (
        <div className="mt-4"><GhostButton onClick={() => setCount((n) => n + DAYS)}>Show more days</GhostButton></div>
      )}
    </>
  )
}

function Summary({ show, history, period }) {
  const dates = `${dayMonth(period.start)} to ${dayMonth(period.end)}`
  const n = `${history.count} payment${history.count === 1 ? '' : 's'}`
  if (show === 'to_sort') return <Note><Strong>{n}</Strong> to sort, {money(history.total)}. They count once they're sorted.</Note>
  if (show === 'ignored') return <Note><Strong>{n}</Strong> marked not spending, {money(history.total)}. Things like fixed costs and money moved between your own accounts.</Note>
  if (show !== 'all') return <Note><Strong>{signed(history.total)}</Strong> on {show} across {n}, {dates}.</Note>
  return (
    <Note>
      <Strong>{signed(history.total)}</Strong> spent across {n}, {dates}.
      {history.toSort > 0 && ` ${history.toSort} still to sort (${money(history.toSortTotal)}), not counted yet.`}
    </Note>
  )
}

// Every payment in a pay month, day by day. Starts on this month; pick an
// earlier one, or one category, from the two lists at the top.
export default function SpendingHistoryCard({ userId, entries, period }) {
  const [month, setMonth] = useState(period.month)
  const [show, setShow] = useState('all')
  const picked = useMemo(() => (month === period.month ? period : periodFor(entries, month)), [entries, month, period])
  const { payments, loading, error, firstDate } = usePaymentHistory(userId, picked.start, picked.end)
  const months = useMemo(() => historyMonths(entries, firstDate, period.month), [entries, firstDate, period.month])
  const history = useMemo(() => paymentHistory(payments, show), [payments, show])
  const everything = useMemo(() => (show === 'all' ? history : paymentHistory(payments)), [payments, show, history])
  const categories = everything.categories.some((c) => c.name === show) || ['all', 'to_sort', 'ignored'].includes(show)
    ? everything.categories
    : [...everything.categories, { name: show, total: 0 }]

  const sortLink = everything.toSort > 0 && (
    <Link to={`/entry?month=${month.slice(0, 7)}`} className="flex min-h-9 items-center gap-1 text-sm font-medium text-neon-yellow hover:underline">
      Sort {everything.toSort} <span aria-hidden="true">→</span>
    </Link>
  )

  return (
    <Card title="Spending history" action={sortLink || undefined}>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${inputClass} sm:w-60`}>
          {months.map((m) => <option key={m} value={m}>{monthLong(m)}{m === period.month ? ' (this month)' : ''}</option>)}
        </select>
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)} className={`${inputClass} sm:w-72`}>
          <option value="all">All payments</option>
          {categories.map((c) => <option key={c.name} value={c.name}>{c.name} · {signed(c.total)}</option>)}
          {(everything.toSort > 0 || show === 'to_sort') && <option value="to_sort">To sort ({everything.toSort})</option>}
          <option value="ignored">Not spending</option>
        </select>
      </div>

      {loading ? (
        <Note>Loading payments…</Note>
      ) : error ? (
        <p className="text-sm text-neon-red">Couldn't load payments: {error}</p>
      ) : everything.count === 0 ? (
        <Note>No payments in {monthLong(month)}.</Note>
      ) : (
        <>
          <Summary show={show} history={history} period={picked} />
          {history.count === 0
            ? <Note>Nothing to show for this in {monthLong(month)}.</Note>
            : <Days key={`${month}|${show}`} days={history.days} partOnly={!['all', 'to_sort', 'ignored'].includes(show)} />}
        </>
      )}
    </Card>
  )
}
