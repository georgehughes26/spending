const sum = (obj) => Object.values(obj ?? {}).reduce((total, v) => total + (Number(v) || 0), 0)

function formatMonthLabel(monthString) {
  return new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(new Date(monthString))
}

// Income is only ever entered once, at month-end -- until then an entry
// sits at 0, so fall back to the previous entry's income as a working
// estimate rather than showing a misleading £0.
function effectiveIncome(entries, index) {
  return Number(entries[index]?.income) || Number(entries[index - 1]?.income) || 0
}

function monthlyLeftover(entries, index) {
  const income = effectiveIncome(entries, index)
  const spent = sum(entries[index].spending)
  return Math.max(0, income - spent)
}

// Each pot is guided by a fixed % of whatever's left over (income - spending)
// that month, but the actual amount transferred (entered at month-end) always
// wins once it's recorded — the % split is just a suggestion until then.
function potContributionForEntry(entries, index, pot) {
  const stored = entries[index].goal_contributions?.[pot.id]
  if (stored !== undefined && stored !== null) return Number(stored) || 0
  return monthlyLeftover(entries, index) * pot.percentage
}

// The contribution figure shown on the dashboard: the actual amount entered
// for the latest month if there is one, otherwise the most recent month
// that actually had one entered (not a guide estimate for the in-progress
// month) — same "carry the last real figure forward" rule as
// effectiveIncome, since a guide computed from a still-£0 income just shows
// a wrong number instead of last month's real one. Also returns which
// month it actually came from, so the UI can say "this month" only when
// that's literally true, and "last month" (or the real month name, if it
// had to reach back further than that) otherwise -- a freshly-created,
// still-empty current month shouldn't get last month's figure mislabelled
// as its own.
//
// A stored literal 0 is treated the same as "not entered" -- the actual
// split form defaults every pot to 0 until touched, so a genuinely unedited
// month saves explicit zeros rather than leaving the key absent. Skipping
// them means an intentional £0 contribution one month reads the same as
// not having entered one, which is the accepted trade-off for not showing
// a wall of fabricated zeros instead.
function resolvedContribution(entries, pot) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const stored = entries[i].goal_contributions?.[pot.id]
    if (stored !== undefined && stored !== null && Number(stored) !== 0) return { value: Number(stored) || 0, index: i }
  }
  const latestIndex = entries.length - 1
  if (latestIndex < 0) return { value: 0, index: -1 }
  return { value: potContributionForEntry(entries, latestIndex, pot), index: latestIndex }
}

function contributionLabel(entries, index) {
  const latestIndex = entries.length - 1
  if (index < 0 || index === latestIndex) return 'this month'
  if (index === latestIndex - 1) return 'last month'
  return formatMonthLabel(entries[index].month)
}

// A pot's value always comes from the closing balance you actually enter —
// never derived from contributions, since growth/loss/fees mean a pound in
// doesn't always mean a pound there. Falls back to the starting balance
// until the first closing balance is recorded.
function latestPotBalance(entries, pot) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const stored = entries[i].account_balances?.[pot.id]
    if (stored !== undefined && stored !== null) return Number(stored) || 0
  }
  return Number(pot.starting_balance) || 0
}

export function deriveSavingsGoals(entries, pots) {
  return (pots ?? []).map((pot) => {
    const { value: monthlyContribution, index } = resolvedContribution(entries, pot)

    return {
      id: pot.id,
      name: pot.name,
      percentage: pot.percentage,
      target: pot.target,
      targetDate: pot.target_date,
      current: latestPotBalance(entries, pot),
      monthlyContribution,
      monthlyContributionLabel: contributionLabel(entries, index),
    }
  })
}
