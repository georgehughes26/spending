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
import { motion } from 'framer-motion'
import { tapScale } from '../components/motion'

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

  return (
    <div className="mx-auto max-w-4xl px-6 py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Monthly Data Entry</h2>
          <p className="mt-1 text-sm text-zinc-400">Enter your figures for a month to update the dashboard.</p>
        </div>
        <label className="text-sm">
          <span className="mb-1 block text-zinc-400">Month</span>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-zinc-100 outline-none focus:border-neon-green"
          />
        </label>
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-neon-red/30 bg-neon-red/10 px-4 py-3 text-sm text-neon-red">
          Couldn't load existing entries: {error}
        </p>
      )}

      {dataLoading ? (
        <p className="text-sm text-zinc-400">Loading your setup…</p>
      ) : (
        <>
          <FixedCostsCard
            costs={fixedCosts}
            total={fixedCostsTotal}
            addCost={addFixedCost}
            updateCost={updateFixedCost}
            onRemove={endFixedCost}
            removeLabel={`Remove from ${formatMonthYear(monthValueToDate(selectedMonth))}`}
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

          <Card title="Weekly Spending" className="mb-5">
            <p className="mb-3 text-sm text-zinc-400">
              Log spending week by week. No need to wait until the month's over.
            </p>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <label className="text-sm">
                <span className="mb-1 block text-zinc-400">Payday from</span>
                <input
                  type="date"
                  value={periodStart}
                  onChange={(e) => {
                    periodEditedRef.current = true
                    setPeriodStart(e.target.value)
                  }}
                  className="min-h-11 w-full rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-zinc-100 outline-none focus:border-neon-green"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-zinc-400">Payday to</span>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => {
                    periodEditedRef.current = true
                    setPeriodEnd(e.target.value)
                  }}
                  className="min-h-11 w-full rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-zinc-100 outline-none focus:border-neon-green"
                />
              </label>
            </div>
            {weeksError && <p className="mb-3 text-sm text-neon-red">{weeksError}</p>}
            {weekSaveError && <p className="mb-3 text-sm text-neon-red">{weekSaveError}</p>}
            {weeksLoading ? (
              <p className="text-sm text-zinc-400">Loading…</p>
            ) : categories.length === 0 ? (
              <p className="text-sm text-zinc-400">
                No spending categories yet. Add some in Settings first.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-white/10">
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
            <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4 text-sm">
              <span className="text-zinc-400">Weekly spending total</span>
              <span className="font-medium text-zinc-100">{formatGBP(weeklyTotal)}</span>
            </div>
          </Card>

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <Card title="Income">
              <NumberField
                id="income"
                label="Income"
                value={form.income}
                onChange={(v) => setForm((prev) => ({ ...prev, income: v }))}
              />
              <div className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Total spent (weekly + fixed costs)</span>
                  <span className="font-medium text-zinc-100">{formatGBP(totalSpending)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Saved this month</span>
                  <span className={`font-medium ${saved_ >= 0 ? 'text-neon-green' : 'text-neon-red'}`}>
                    {formatGBP(saved_)}
                  </span>
                </div>
              </div>
            </Card>

            {pots.length > 0 && (
              <Card title="Pot Closing Balances (end of month)">
                <p className="mb-4 text-sm text-zinc-400">
                  Enter each pot's real closing balance from wherever it's held. This drives Total Savings and
                  the Goal Tracker, so growth or loss shows up automatically. Each starts from the last balance
                  you entered.
                </p>
                {autoPots.length > 0 && (
                  <p className="mb-4 text-sm text-zinc-300">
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

            {pots.length === 0 ? (
              <Card title="Savings Split">
                <p className="text-sm text-zinc-400">
                  No savings pots yet. Add some in Settings first.
                </p>
              </Card>
            ) : (
              <>
                <Card title="Savings Split (guide)">
                  <p className="mb-4 text-sm text-zinc-400">
                    Whatever's left after spending ({formatGBP(saved_)}) would split like this. It's a guide,
                    not what actually happened.
                  </p>
                  <ul className="flex flex-col divide-y divide-white/10">
                    {pots.map((pot) => (
                      <li key={pot.id} className="flex items-center justify-between py-2 text-sm">
                        <span className="text-zinc-300">
                          {pot.name} <span className="text-xs text-zinc-400">({Math.round(pot.percentage * 100)}%)</span>
                        </span>
                        <span className="font-medium text-zinc-100">
                          {formatGBP(Math.max(0, saved_) * pot.percentage)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>

                <Card title="Actual Savings Split">
                  <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <p className="text-sm text-zinc-400">
                      At the end of the month, enter what actually went into each pot. This feeds the
                      Contributions total on your dashboard. It doesn't affect the pot's balance, which comes
                      from the closing balance above.
                    </p>
                    <motion.button {...tapScale}
                      type="button"
                      onClick={() => {
                        for (const p of pots) editedSplitPotsRef.current.add(p.id)
                        setActualSplit(
                          Object.fromEntries(
                            pots.map((p) => [p.id, Math.round(Math.max(0, saved_) * p.percentage)]),
                          ),
                        )
                      }}
                      className="min-h-11 shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-neon-green/40 px-3 text-sm font-medium text-neon-green transition-colors duration-150 hover:bg-neon-green/10"
                    >
                      Copy guide amounts
                    </motion.button>
                  </div>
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
                  <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4 text-sm">
                    <span className="text-zinc-400">Total actually saved</span>
                    <span className="font-medium text-zinc-100">
                      {formatGBP(Object.values(actualSplit).reduce((t, v) => t + (Number(v) || 0), 0))}
                    </span>
                  </div>
                </Card>
              </>
            )}

            <Card title="Notes">
              <textarea
                value={form.notes}
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="e.g. Stayed £150 under food budget, shopping increased by £200..."
                rows={3}
                className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-neon-green"
              />
            </Card>

            {saveError && <p className="text-sm text-neon-red">{saveError}</p>}
            {saved && <p className="text-sm text-neon-green">Saved {formatMonthYear(monthValueToDate(selectedMonth))}.</p>}

            <div className="flex flex-wrap items-center gap-3">
              <motion.button {...tapScale}
                type="submit"
                disabled={saving || loading}
                className="min-h-11 cursor-pointer rounded-lg bg-neon-green px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-neon-green/85 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? 'Saving…' : existingEntry ? 'Update month' : 'Save month'}
              </motion.button>
              {existingEntry && (
                <motion.button {...tapScale}
                  type="button"
                  onClick={handleDelete}
                  className="min-h-11 cursor-pointer rounded-lg px-3 text-sm font-medium text-neon-red transition-colors duration-150 hover:bg-neon-red/10 hover:text-neon-red"
                >
                  Delete this month's entry
                </motion.button>
              )}
            </div>
          </form>
        </>
      )}

      <div className="mt-8">
        <h3 className="mb-3 text-sm font-medium uppercase tracking-wide text-zinc-400">Past entries</h3>
        {loading ? (
          <p className="text-sm text-zinc-400">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-zinc-400">No entries yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-white/10 rounded-xl border border-white/10">
            {[...entries].reverse().map((e) => (
              <li key={e.id} className="flex items-center justify-between py-1 pl-4 pr-2 text-sm">
                <span className="text-zinc-200">{formatMonthYear(e.month)}</span>
                <motion.button {...tapScale}
                  type="button"
                  onClick={() => setSelectedMonth(dateToMonthValue(e.month))}
                  className="min-h-11 cursor-pointer rounded-lg px-3 font-medium text-neon-green transition-colors duration-150 hover:bg-neon-green/10 hover:text-neon-green"
                >
                  Edit
                </motion.button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
