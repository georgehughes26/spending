import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Card from '../components/Card'
import NumberField from '../components/NumberField'
import WeekEntryRow from '../components/WeekEntryRow'
import FixedCostsCard from '../components/FixedCostsCard'
import PaymentsCard from '../components/payments/PaymentsCard'
import { usePayments } from '../hooks/usePayments'
import { bucketFor, weekSpendingFromPayments } from '../lib/payments/sorting'
import { readT212Statement } from '../lib/payments/t212'
import { useAuth } from '../context/AuthContext'
import { useMonthlyEntries } from '../hooks/useMonthlyEntries'
import { aggregateWeeklySpending, useWeeklySpending } from '../hooks/useWeeklySpending'
import { lastDayOfMonth } from '../utils/weeks'
import { useFixedCosts } from '../hooks/useFixedCosts'
import { useSavingsPots } from '../hooks/useSavingsPots'
import { useSpendingCategories } from '../hooks/useSpendingCategories'
import { formatGBP, formatMonthYear } from '../utils/format'
import { listText } from '../utils/ago'
import { defaultPeriod } from '../lib/money/insights'
import { inputClass, MainButton } from '../components/health/parts'
import { SmallButton } from '../components/bets/parts'

const FIXED_COSTS_CATEGORY = 'Fixed Monthly Costs'

function currentMonthValue() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthValueToDate(monthValue) {
  return `${monthValue}-01`
}

function dateToMonthValue(dateString) {
  return dateString.slice(0, 7)
}

function emptyForm() {
  return {
    income: 0,
    notes: '',
  }
}

function emptyGoalSplit(pots) {
  return Object.fromEntries(pots.map((p) => [p.id, 0]))
}

// Closing balances carry forward from the last month each pot was entered
// in (even if it was skipped since), falling back to its starting balance
// if it's never been entered.
function latestClosingBalances(entries, pots, monthValue) {
  const prior = entries
    .filter((e) => dateToMonthValue(e.month) < monthValue)
    .sort((a, b) => b.month.localeCompare(a.month))
  return Object.fromEntries(
    pots.map((pot) => {
      const last = prior.find((e) => e.account_balances?.[pot.id] != null)
      return [pot.id, last ? last.account_balances[pot.id] : Number(pot.starting_balance) || 0]
    }),
  )
}

export default function DataEntryPage() {
  const { user } = useAuth()
  const { entries, loading, error, saveEntry, deleteEntry } = useMonthlyEntries(user?.id)
  useEffect(() => {
    if (!loading) setEntriesReady(true)
  }, [loading])
  // ?month=2026-11 opens that month, as the dashboard's links do.
  const [searchParams] = useSearchParams()
  const linkedMonth = searchParams.get('month')
  const [selectedMonth, setSelectedMonth] = useState(/^\d{4}-\d{2}$/.test(linkedMonth ?? '') ? linkedMonth : currentMonthValue())
  // Turns true once, when the months first load, so a month with no payday
  // dates of its own can start the day after the month before's payday.
  const [entriesReady, setEntriesReady] = useState(false)
  const [periodStart, setPeriodStart] = useState(monthValueToDate(currentMonthValue()))
  const [periodEnd, setPeriodEnd] = useState(lastDayOfMonth(currentMonthValue()))
  const { buckets, weeks, loading: weeksLoading, error: weeksError, saveWeek } = useWeeklySpending(
    user?.id,
    selectedMonth,
    periodStart,
    periodEnd,
  )
  const {
    activeCosts: fixedCosts,
    total: fixedCostsTotal,
    loading: fixedCostsLoading,
    addCost: addFixedCost,
    updateCost: updateFixedCost,
    endCost: endFixedCost,
  } = useFixedCosts(user?.id, selectedMonth)
  const { pots, loading: potsLoading } = useSavingsPots(user?.id)
  const { categories: categoryRows, loading: categoriesLoading } = useSpendingCategories(user?.id)
  const categories = useMemo(() => categoryRows.map((c) => c.name), [categoryRows])
  // Pots following a Monzo or Trading 212 balance update by themselves.
  const autoPots = pots.filter((p) => p.live_source)
  const handPots = pots.filter((p) => !p.live_source)
  const paymentData = usePayments(user?.id, periodStart, periodEnd)

  // True only when the user has actually typed into a payday input since
  // the last save -- see the payday-sync effect below for why this exists.
  const periodEditedRef = useRef(false)

  // Which pots' closing-balance / actual-split fields the user has actually
  // typed into this month -- see handleSubmit for why this matters: the
  // inputs are pre-filled with carried-forward/guide defaults for
  // convenience, and saving unedited defaults as if they were confirmed
  // figures is exactly the bug that made every pot's September balance and
  // contribution look "real" when nothing had actually been entered.
  const editedBalancePotsRef = useRef(new Set())
  const editedSplitPotsRef = useRef(new Set())

  const [form, setForm] = useState(emptyForm())
  const [closingBalances, setClosingBalances] = useState({})
  const [actualSplit, setActualSplit] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [saved, setSaved] = useState(false)
  const [weekSaveError, setWeekSaveError] = useState(null)

  const existingEntry = useMemo(
    () => entries.find((e) => dateToMonthValue(e.month) === selectedMonth),
    [entries, selectedMonth],
  )

  useEffect(() => {
    if (existingEntry) {
      setForm({
        income: existingEntry.income ?? 0,
        notes: existingEntry.notes ?? '',
      })
      setClosingBalances({ ...latestClosingBalances(entries, pots, selectedMonth), ...existingEntry.account_balances })
    } else {
      setForm(emptyForm())
      setClosingBalances(latestClosingBalances(entries, pots, selectedMonth))
    }
    setActualSplit({ ...emptyGoalSplit(pots), ...existingEntry?.goal_contributions })
    const fallback = defaultPeriod(entries, monthValueToDate(selectedMonth))
    setPeriodStart(existingEntry?.period_start ?? fallback.start)
    setPeriodEnd(existingEntry?.period_end ?? fallback.end)
    periodEditedRef.current = false
    editedBalancePotsRef.current = new Set()
    editedSplitPotsRef.current = new Set()
    setSaved(false)
    setSaveError(null)
    // Keyed on the entry's id, not the entry object or the entries array --
    // those get a new reference on every refetch (including ones triggered
    // by totally unrelated saves, like the fixedCostsTotal sync below),
    // which would otherwise re-run this and stomp on an in-progress payday
    // edit before it's had a chance to save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMonth, existingEntry?.id, pots, entriesReady])

  // Keeps a saved month's payday dates in sync as soon as they're edited,
  // the same way fixedCostsTotal below syncs itself -- no separate save step.
  // Gated on periodEditedRef (set only by the actual input's onChange), not
  // on comparing periodStart/periodEnd against existingEntry's stored
  // values -- that comparison raced with the effect above: when existingEntry
  // first loads, both effects fire in the same commit, and this one would
  // read periodEnd from *this render's* stale closure (still the pre-load
  // default) while existingEntry already reflected the freshly-loaded value,
  // making a load look like an edit and saving the stale default over the
  // real one. A dirty flag set only by genuine user input sidesteps that
  // entirely, regardless of effect ordering.
  //
  // Only period_start/period_end are sent: saveEntry upserts, and Postgres'
  // ON CONFLICT DO UPDATE only touches columns actually present in the
  // payload, so every other field is left exactly as it is in the database.
  useEffect(() => {
    if (!existingEntry || !periodEditedRef.current) return
    periodEditedRef.current = false

    saveEntry({
      id: existingEntry.id,
      month: existingEntry.month,
      period_start: periodStart,
      period_end: periodEnd,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodStart, periodEnd, existingEntry])

  const weeksByStart = useMemo(
    () => Object.fromEntries(weeks.map((w) => [w.week_start, w])),
    [weeks],
  )

  const weeklyTotal = useMemo(() => {
    const totals = aggregateWeeklySpending(weeks)
    return Object.values(totals).reduce((t, v) => t + v, 0)
  }, [weeks])

  const totalSpending = weeklyTotal + fixedCostsTotal
  const saved_ = (Number(form.income) || 0) - totalSpending

  // Keeps the already-saved month's spending total in sync whenever the
  // fixed costs list changes, without needing a separate save action.
  useEffect(() => {
    // Wait until fixed costs have actually finished loading — otherwise
    // fixedCostsTotal briefly reads as 0 on first mount and this would fire
    // a spurious save that wipes the real total.
    if (!existingEntry || fixedCostsLoading) return
    const storedFixed = Number(existingEntry.spending?.[FIXED_COSTS_CATEGORY]) || 0
    if (storedFixed === fixedCostsTotal) return

    // Only id/month/spending -- see the comment on the payday-sync effect
    // above for why every other field, including period_start/period_end,
    // is deliberately left out of this payload.
    saveEntry({
      id: existingEntry.id,
      month: existingEntry.month,
      spending: { ...existingEntry.spending, [FIXED_COSTS_CATEGORY]: fixedCostsTotal },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixedCostsTotal, fixedCostsLoading, existingEntry])

  // Weeks with sorted payments take their spending from them.
  const paymentWeeks = useMemo(
    () => weekSpendingFromPayments(paymentData.payments, buckets, categories),
    [paymentData.payments, buckets, categories],
  )

  // Saving weeks only touches weekly_spending + the aggregate spending total
  // synced onto monthly_entries — it never overwrites income/balances/notes
  // with whatever's currently sitting in the form (those need "Update month").
  const saveWeeks = async (list) => {
    setWeekSaveError(null)
    try {
      for (const w of list) await saveWeek(w.weekStart, w.weekEnd, w.spending)
      const updatedWeeks = [
        ...weeks.filter((w) => !list.some((l) => l.weekStart === w.week_start)),
        ...list.map((l) => ({ week_start: l.weekStart, spending: l.spending })),
      ]
      const totals = { ...aggregateWeeklySpending(updatedWeeks), [FIXED_COSTS_CATEGORY]: fixedCostsTotal }

      await saveEntry({
        ...(existingEntry ? { id: existingEntry.id } : {}),
        month: monthValueToDate(selectedMonth),
        income: existingEntry?.income ?? 0,
        spending: totals,
        // Never fabricated from carried-forward defaults -- a brand new
        // month with no closing balance entered yet should stay empty here
        // so the dashboard's "no real data yet" fallbacks kick in, rather
        // than silently locking in last month's numbers as if confirmed.
        account_balances: existingEntry?.account_balances ?? {},
        goal_contributions: existingEntry?.goal_contributions ?? {},
        house_contribution_me: existingEntry?.house_contribution_me ?? 0,
        house_contribution_partner: existingEntry?.house_contribution_partner ?? 0,
        notes: existingEntry?.notes ?? '',
        period_start: periodStart,
        period_end: periodEnd,
      })
    } catch (err) {
      setWeekSaveError(err.message)
      throw err
    }
  }

  const handleWeekSave = (weekStart, weekEnd, spending) => saveWeeks([{ weekStart, weekEnd, spending }])

  const uploadStatement = async (file) => {
    const { pdfText } = await import('../lib/payments/pdfText')
    const { payments, problems } = readT212Statement(await pdfText(file))
    if (!payments.length) return { problems }
    const added = await paymentData.importPayments(payments)
    return { added, skipped: payments.length - added, problems }
  }

  // Saves sorting changes, then works out again every week they touched.
  const changePayments = async (changes) => {
    const fresh = await paymentData.applyChanges(changes)
    const fromPayments = weekSpendingFromPayments(fresh, buckets, categories)
    const zero = Object.fromEntries(categories.map((c) => [c, 0]))
    const touched = [...new Set(changes.map((c) => bucketFor(c.date, buckets)).filter(Boolean))]
    if (touched.length) {
      await saveWeeks(touched.map((b) => ({ weekStart: b.weekStart, weekEnd: b.weekEnd, spending: fromPayments[b.weekStart] ?? zero })))
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setSaveError(null)
    setSaved(false)
    try {
      // Only pots the user actually typed into this session go in, merged
      // over whatever was already stored -- the fields are pre-filled with
      // carried-forward/guide defaults for convenience, and every pot used
      // to get saved regardless of whether it was touched, which made an
      // untouched default look exactly like a confirmed real figure (the
      // dashboard has no way to tell the two apart once they're both just
      // "a number in the column").
      const editedBalances = Object.fromEntries(
        pots
          .filter((p) => editedBalancePotsRef.current.has(p.id))
          .map((p) => [p.id, Number(closingBalances[p.id]) || 0]),
      )
      const editedSplit = Object.fromEntries(
        pots
          .filter((p) => editedSplitPotsRef.current.has(p.id))
          .map((p) => [p.id, Number(actualSplit[p.id]) || 0]),
      )

      await saveEntry({
        ...(existingEntry ? { id: existingEntry.id } : {}),
        month: monthValueToDate(selectedMonth),
        income: Number(form.income) || 0,
        spending: existingEntry?.spending ?? {},
        account_balances: { ...(existingEntry?.account_balances ?? {}), ...editedBalances },
        goal_contributions: { ...(existingEntry?.goal_contributions ?? {}), ...editedSplit },
        house_contribution_me: existingEntry?.house_contribution_me ?? 0,
        house_contribution_partner: existingEntry?.house_contribution_partner ?? 0,
        notes: form.notes,
        period_start: periodStart,
        period_end: periodEnd,
      })
      setSaved(true)
    } catch (err) {
      setSaveError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!existingEntry) return
    if (!window.confirm(`Delete the entry for ${formatMonthYear(existingEntry.month)}?`)) return
    await deleteEntry(existingEntry.id)
  }

  const dataLoading = potsLoading || categoriesLoading
  const monthLabel = formatMonthYear(monthValueToDate(selectedMonth))
  const actualTotal = Object.values(actualSplit).reduce((t, v) => t + (Number(v) || 0), 0)

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Monthly Data Entry</h2>
          <p className="mt-1.5 text-gh-muted">Enter your figures for a month to update the dashboard.</p>
        </div>
        <label className="block w-full sm:w-52">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Month</span>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className={`${inputClass} gh-num cursor-pointer`}
          />
        </label>
      </header>

      {error && (
        <p className="rounded-xl border border-gh-red/30 bg-gh-red/10 px-4 py-3 text-[13px] text-gh-red">
          Couldn't load existing entries: {error}
        </p>
      )}

      {dataLoading ? (
        <p className="text-[13px] text-gh-faint">Loading your setup…</p>
      ) : (
        <>
          <FixedCostsCard
            costs={fixedCosts}
            total={fixedCostsTotal}
            addCost={addFixedCost}
            updateCost={updateFixedCost}
            onRemove={endFixedCost}
            removeLabel={`Remove from ${monthLabel}`}
            showRange
            description="Recurring costs like rent, subscriptions, or council tax. Adding one here applies it from this month onward and leaves earlier months untouched. Removing it stops it from this month onward too."
            emptyLabel="No fixed costs for this month yet."
          />

          <PaymentsCard
            payments={paymentData.payments}
            rules={paymentData.rules}
            categories={categories}
            toSortElsewhere={paymentData.toSortElsewhere}
            entries={entries}
            selectedMonth={monthValueToDate(selectedMonth)}
            onPickMonth={(month) => setSelectedMonth(month.slice(0, 7))}
            loading={paymentData.loading}
            error={paymentData.error}
            onUpload={uploadStatement}
            onChange={changePayments}
          />

          <Card title="Weekly Spending">
            <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
              Log spending week by week. No need to wait until the month's over.
            </p>
            <div className="mb-4 grid grid-cols-2 gap-3 sm:flex sm:items-center">
              <label className="block sm:w-48">
                <span className="mb-1.5 block text-[13px] text-gh-muted">Payday from</span>
                <input
                  type="date"
                  value={periodStart}
                  onChange={(e) => {
                    periodEditedRef.current = true
                    setPeriodStart(e.target.value)
                  }}
                  className={`${inputClass} gh-num`}
                />
              </label>
              <label className="block sm:w-48">
                <span className="mb-1.5 block text-[13px] text-gh-muted">Payday to</span>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => {
                    periodEditedRef.current = true
                    setPeriodEnd(e.target.value)
                  }}
                  className={`${inputClass} gh-num`}
                />
              </label>
            </div>
            {weeksError && <p className="mb-3 text-[13px] text-gh-red">{weeksError}</p>}
            {weekSaveError && <p className="mb-3 text-[13px] text-gh-red">{weekSaveError}</p>}
            {weeksLoading ? (
              <p className="text-[13px] text-gh-faint">Loading…</p>
            ) : categories.length === 0 ? (
              <p className="text-[13px] text-gh-muted">
                No spending categories yet. Add some in Settings first.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-gh-divider border-t border-gh-divider">
                {buckets.map((bucket) => (
                  <WeekEntryRow
                    key={bucket.weekStart}
                    weekStart={bucket.weekStart}
                    weekEnd={bucket.weekEnd}
                    categories={categories}
                    initialSpending={paymentWeeks[bucket.weekStart] ?? weeksByStart[bucket.weekStart]?.spending}
                    fromPayments={Boolean(paymentWeeks[bucket.weekStart])}
                    onSave={handleWeekSave}
                  />
                ))}
              </ul>
            )}
            <div className="mt-2 flex items-center justify-between border-t border-gh-line pt-4 text-sm">
              <span className="text-gh-muted">Weekly spending total</span>
              <span className="gh-num font-semibold text-gh-ink">{formatGBP(weeklyTotal)}</span>
            </div>
          </Card>

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card title="Income" className="h-full">
                <NumberField
                  id="income"
                  label="Income"
                  value={form.income}
                  onChange={(v) => setForm((prev) => ({ ...prev, income: v }))}
                />
                <dl className="mt-4 flex flex-col gap-2 border-t border-gh-line pt-4 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-gh-muted">Total spent (weekly + fixed costs)</dt>
                    <dd className="gh-num font-semibold text-gh-ink">{formatGBP(totalSpending)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-gh-muted">Saved this month</dt>
                    <dd className={`gh-num text-lg font-semibold ${saved_ >= 0 ? 'text-gh-green' : 'text-gh-red'}`}>
                      {formatGBP(saved_)}
                    </dd>
                  </div>
                </dl>
              </Card>

              {pots.length === 0 ? (
                <Card title="Savings Split" className="h-full">
                  <p className="text-[13px] text-gh-muted">
                    No savings pots yet. Add some in Settings first.
                  </p>
                </Card>
              ) : (
                <Card title="Savings Split (guide)" className="h-full">
                  <p className="-mt-2.5 mb-3 max-w-[70ch] text-[13px] text-gh-muted">
                    Whatever's left after spending (<span className="gh-num">{formatGBP(saved_)}</span>) would split like this. It's a guide,
                    not what actually happened.
                  </p>
                  <ul className="flex flex-col divide-y divide-gh-divider">
                    {pots.map((pot) => (
                      <li key={pot.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="text-gh-soft">
                          {pot.name} <span className="gh-num text-xs text-gh-faint">({Math.round(pot.percentage * 100)}%)</span>
                        </span>
                        <span className="gh-num font-semibold text-gh-ink">
                          {formatGBP(Math.max(0, saved_) * pot.percentage)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              {pots.length > 0 && (
                <Card title="Pot Closing Balances (end of month)" className="h-full">
                  <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
                    Enter each pot's real closing balance from wherever it's held. This drives Total Savings and
                    the Goal Tracker, so growth or loss shows up automatically. Each starts from the last balance
                    you entered.
                  </p>
                  {autoPots.length > 0 && (
                    <p className="mb-4 rounded-[10px] border border-gh-line bg-gh-inset px-3 py-2 text-[13px] text-gh-soft">
                      {listText(autoPots.map((p) => p.name))} update{autoPots.length === 1 ? 's' : ''} by themselves from your bank, so {autoPots.length === 1 ? "it isn't" : "they aren't"} listed here. Change that in Settings, Bank connections.
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {handPots.map((pot) => (
                      <NumberField
                        key={pot.id}
                        id={`closing-${pot.id}`}
                        label={pot.name}
                        value={closingBalances[pot.id] ?? 0}
                        onChange={(v) => {
                          editedBalancePotsRef.current.add(pot.id)
                          setClosingBalances((prev) => ({ ...prev, [pot.id]: v }))
                        }}
                      />
                    ))}
                  </div>
                </Card>
              )}

              {pots.length > 0 && (
                <Card
                  title="Actual Savings Split"
                  className="h-full"
                  action={
                    <SmallButton
                      tone="accent"
                      onClick={() => {
                        for (const p of pots) editedSplitPotsRef.current.add(p.id)
                        setActualSplit(
                          Object.fromEntries(
                            pots.map((p) => [p.id, Math.round(Math.max(0, saved_) * p.percentage)]),
                          ),
                        )
                      }}
                    >
                      Copy guide amounts
                    </SmallButton>
                  }
                >
                  <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
                    At the end of the month, enter what actually went into each pot. This feeds the
                    Contributions total on your dashboard. It doesn't affect the pot's balance, which comes
                    from the closing balance above.
                  </p>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {pots.map((pot) => (
                      <NumberField
                        key={pot.id}
                        id={`actual-${pot.id}`}
                        label={pot.name}
                        value={actualSplit[pot.id] ?? 0}
                        onChange={(v) => {
                          editedSplitPotsRef.current.add(pot.id)
                          setActualSplit((prev) => ({ ...prev, [pot.id]: v }))
                        }}
                      />
                    ))}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-gh-line pt-4 text-sm">
                    <span className="text-gh-muted">Total actually saved</span>
                    <span className="gh-num font-semibold text-gh-ink">{formatGBP(actualTotal)}</span>
                  </div>
                </Card>
              )}
            </div>

            <Card title="Notes">
              <textarea
                aria-label="Notes"
                value={form.notes}
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="e.g. Stayed £150 under food budget, shopping increased by £200..."
                rows={3}
                className={`${inputClass} py-2.5`}
              />
            </Card>

            {saveError && <p className="text-[13px] text-gh-red">{saveError}</p>}
            {saved && <p className="text-[13px] text-gh-green" role="status">Saved {monthLabel}.</p>}

            <div className="flex flex-wrap items-center gap-3">
              <MainButton type="submit" disabled={saving || loading} className="min-h-11 px-5">
                {saving ? 'Saving…' : existingEntry ? 'Update month' : 'Save month'}
              </MainButton>
              {existingEntry && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="min-h-11 cursor-pointer rounded-full px-4 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
                >
                  Delete this month's entry
                </button>
              )}
            </div>
          </form>
        </>
      )}

      <section className="mt-3" aria-labelledby="past-entries">
        <h3 id="past-entries" className="mb-3 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">Past entries</h3>
        {loading ? (
          <p className="text-[13px] text-gh-faint">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="text-[13px] text-gh-muted">No entries yet.</p>
        ) : (
          <ul className="grid grid-cols-1 overflow-hidden rounded-2xl border border-gh-line bg-gh-panel sm:grid-cols-2 lg:grid-cols-3">
            {[...entries].reverse().map((e) => {
              const current = dateToMonthValue(e.month) === selectedMonth
              return (
                <li key={e.id} className="-mt-px -ml-px flex items-center justify-between border-t border-l border-gh-divider py-1 pr-2 pl-4 text-sm">
                  <span className={current ? 'font-semibold text-gh-ink' : 'text-gh-soft'}>
                    {formatMonthYear(e.month)}
                    {current && <span className="ml-2 text-xs font-normal text-gh-accent">Open</span>}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedMonth(dateToMonthValue(e.month))}
                    aria-current={current ? 'true' : undefined}
                    className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-accent transition-colors duration-150 hover:bg-[rgb(142_162_255/0.10)]"
                  >
                    Edit
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
