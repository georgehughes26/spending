// The sums behind the dashboard's Road to house: the first month you could buy, with a lodger and on your own.
// Pure functions: no database, no React. Months are 'YYYY-MM' strings.

// What it starts from until you save your own (18 Dec 2026). The bills are for a small two-bed in council tax band A:
// council tax, energy, water, broadband, TV licence and home insurance. The rate is for a 10% deposit.
export const HOUSE_DEFAULTS = {
  salary: 37000,
  price: 180000,
  lodger: 500,
  bonusPct: 10.5,
  billsLodger: 399,
  billsAlone: 329,
  rate: 5.49,
  years: 35,
  keptBack: 8000,
  interest: 3,
  loanEnds: '2029-03',
  countBonuses: false,
  pots: {}, // pot id -> whether it counts, for pots you've switched on or off
}

// The numbers you can change. The house price stops at £300,000 because a first-time buyer pays stamp duty above it,
// and the salary at £100,000 because tax works differently above that.
export const HOUSE_FIELDS = [
  { key: 'salary', label: 'Salary', unit: '£', min: 10000, max: 100000, step: 500 },
  { key: 'price', label: 'House price', unit: '£', min: 50000, max: 300000, step: 1000 },
  { key: 'lodger', label: "Lodger's rent a month", unit: '£', min: 0, max: 2000, step: 10 },
  { key: 'billsLodger', label: 'Bills a month with a lodger', unit: '£', min: 0, max: 2000, step: 1 },
  { key: 'billsAlone', label: 'Bills a month on your own', unit: '£', min: 0, max: 2000, step: 1 },
  { key: 'rate', label: 'Mortgage rate, 10% deposit', unit: '%', min: 0.1, max: 15, step: 0.01 },
  { key: 'years', label: 'Mortgage length', unit: 'years', min: 5, max: 40, step: 1 },
  { key: 'keptBack', label: 'Kept back for fees, furniture and emergencies', unit: '£', min: 0, max: 50000, step: 100 },
  { key: 'bonusPct', label: 'Bonuses, share of salary', unit: '%', min: 0, max: 100, step: 0.5 },
  { key: 'interest', label: 'Interest on savings', unit: '%', min: 0, max: 15, step: 0.1 },
]

const isMonth = (v) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(v ?? '')
const inRange = (f, v) => v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= f.min && Number(v) <= f.max

// Typed or saved numbers made safe to use. Anything missing or out of range is listed in `wrong` and takes its value
// from `fallback` instead.
export function readHouse(typed, fallback = HOUSE_DEFAULTS) {
  const values = { ...fallback }
  const wrong = []
  for (const f of HOUSE_FIELDS) {
    if (inRange(f, typed?.[f.key])) values[f.key] = Number(typed[f.key])
    else wrong.push(f.key)
  }
  if (isMonth(typed?.loanEnds)) values.loanEnds = typed.loanEnds
  else wrong.push('loanEnds')
  if (typeof typed?.countBonuses === 'boolean') values.countBonuses = typed.countBonuses
  if (typed?.pots && typeof typed.pots === 'object') values.pots = typed.pots
  return { values, wrong }
}

// Pension and holiday money don't count towards a house unless you say so.
export const potCounts = (pot, chosen = {}) => chosen[pot.id] ?? !/pension|holiday/i.test(pot.name)
const isLisa = (pot) => /\blisa\b/i.test(pot.name)
const isRent = (cost) => /^rent\b/i.test(cost.name.trim())
const isCarLoan = (cost) => /^car( loan| finance)?$/i.test(cost.name.trim())

const sum = (list, value) => list.reduce((t, x) => t + (Number(value(x)) || 0), 0)

export function monthOn(month, n) {
  const [y, m] = month.split('-').map(Number)
  const i = y * 12 + m - 1 + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

// Yearly pay after a 5% pension, income tax and National Insurance (2026/27 bands, frozen until at least 2028). At the
// old £35,000 this gives £2,288 a month against the £2,284 actually paid.
function takeHome(gross) {
  const pay = gross * 0.95
  const between = (from, to) => Math.max(0, Math.min(pay, to) - from)
  return pay - between(12570, 50270) * 0.28 - between(50270, Infinity) * 0.42
}

// A bigger deposit gets a cheaper rate. These are the gaps from the 10% deposit rate on Rightmove's average rates,
// 18 Dec 2026.
const rateFor = (rate, share) => rate + (share <= 0.75 ? -0.23 : share <= 0.85 ? -0.12 : share <= 0.9 ? 0 : 0.36)

function payment(loan, rate, years) {
  const r = rate / 1200
  return (loan * r) / (1 - (1 + r) ** -(years * 12))
}

const HORIZON = 120 // months: past 10 years it just says it's a long way off
const SALARY_TIMES = 4.5 // what lenders usually lend
const LEAST_DEPOSIT = 0.05
const LISA_A_MONTH = 4000 / 12 // the most a LISA earns the 25% bonus on

// Goes forward a month at a time, adding what you save, until you could get the mortgage and still have at least £1 a month left over.
// `spending` is a usual month's spending without fixed costs; `fixedCosts` are the ones running now; pots need
// `current` and `percentage`.
export function roadToHouse({ settings: s, pots, fixedCosts, spending, today }) {
  const start = today.slice(0, 7)
  const pay = takeHome(s.salary) / 12
  const bonus = takeHome(s.salary * (1 + s.bonusPct / 100)) / 12 - pay
  const rent = sum(fixedCosts.filter(isRent), (c) => c.amount)
  const carLoan = sum(fixedCosts.filter(isCarLoan), (c) => c.amount)
  const otherFixed = sum(fixedCosts, (c) => c.amount) - rent - carLoan
  const loanIn = (month) => (month <= s.loanEnds ? carLoan : 0)

  const counted = pots.filter((p) => potCounts(p, s.pots))
  const split = sum(pots, (p) => p.percentage)
  const shareOf = (list) => (split ? sum(list, (p) => p.percentage) / split : 0)
  const savedIn = (month) => {
    const left = pay + bonus - rent - otherFixed - loanIn(month) - spending
    const own = left * shareOf(counted)
    const lisaBonus = Math.min(LISA_A_MONTH, Math.max(0, left * shareOf(counted.filter(isLisa)))) * 0.25
    return { own, lisaBonus, total: own + lisaBonus }
  }

  const buyIn = (month, saved, withLodger) => {
    const loan = loanIn(month)
    const deposit = Math.min(s.price, Math.max(0, saved - s.keptBack))
    const borrowed = s.price - deposit
    const needDeposit = Math.max(s.price - Math.max(0, SALARY_TIMES * (s.salary - loan * 12)), s.price * LEAST_DEPOSIT)
    const mortgage = payment(borrowed, rateFor(s.rate, borrowed / s.price), s.years)
    const bills = withLodger ? s.billsLodger : s.billsAlone
    const lodger = withLodger ? s.lodger : 0
    const bonuses = s.countBonuses ? bonus : 0
    const fixed = otherFixed + loan
    const left = pay + bonuses + lodger - mortgage - bills - fixed - spending
    return { month, deposit, borrowed, needDeposit, pay, bonuses, lodger, mortgage, bills, fixed, spending, left, hasDeposit: saved - s.keptBack >= needDeposit }
  }

  const months = [{ month: start, saved: sum(counted, (p) => p.current) }]
  for (let n = 1; n <= HORIZON; n++) {
    const month = monthOn(start, n)
    months.push({ month, saved: months[n - 1].saved * (1 + s.interest / 1200) + savedIn(month).total })
  }

  const estimate = (withLodger) => {
    const all = months.map((m) => buyIn(m.month, m.saved, withLodger))
    const i = all.findIndex((b) => b.hasDeposit && b.left >= 1)
    const ready = i < 0 ? null : i
    const before = ready == null ? all.at(-1) : all[ready - 1]
    return {
      ready, // months from now, 0 for now, null for not within 10 years
      now: all[0],
      then: all[ready ?? 0],
      waitingFor: ready === 0 ? null : before.left < 1 ? 'month' : 'deposit',
      // The car loan finishing is what tips it over.
      loanFrees: ready > 0 && carLoan > 0 && before.left < 1 && before.month === s.loanEnds ? carLoan : 0,
    }
  }

  const withLodger = estimate(true)
  const need = withLodger.now.needDeposit + s.keptBack
  return { saved: months[0].saved, need, needDeposit: withLodger.now.needDeposit, adding: savedIn(monthOn(start, 1)), hasCarLoan: carLoan > 0, withLodger, alone: estimate(false) }
}
