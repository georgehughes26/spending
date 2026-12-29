import { useId, useState } from 'react'
import { HOUSE_FIELDS, potCounts, readHouse, roadToHouse } from '../../lib/money/house'
import Card from '../Card'
import { PillButton } from '../greyhounds/ui'
import { GhostButton, inputClass, MainButton, Note } from '../health/parts'
import { gbp, monthLong } from './format'

const monthText = (month) => monthLong(`${month}-01`)
const less = (v) => (Math.round(v) < 0 ? `−${gbp(-v)}` : gbp(v))
const [SALARY, PRICE, ...OTHERS] = HOUSE_FIELDS
const PRICES = [150000, 160000, 170000, 180000, 190000, 200000]
const shortMonth = (month) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`))
const readyText = (e) => (e.ready == null ? 'Over 10 years' : e.ready === 0 ? 'Now' : shortMonth(e.then.month))

// "In 10 months", "In 2 years 4 months"
function fromNow(n) {
  const years = n < 24 ? 0 : Math.floor(n / 12)
  const months = n - years * 12
  const part = (v, word) => (v ? `${v} ${word}${v === 1 ? '' : 's'}` : '')
  return `In ${[part(years, 'year'), part(months, 'month')].filter(Boolean).join(' ')}`
}

// One number you can change, with its £, % or "years". `inline` puts the label beside it.
function HouseField({ field, value, wrong, onChange, inline = false }) {
  const id = useId()
  const range = field.unit === '£' ? `${gbp(field.min)} to ${gbp(field.max)}` : `${field.min} to ${field.max}`
  return (
    <div className={inline ? 'grid grid-cols-[auto_120px] items-center gap-x-3' : 'min-w-0'}>
      <label htmlFor={id} className={`text-[13px] text-gh-muted ${inline ? 'max-sm:min-w-[76px]' : 'mb-1.5 block'}`}>{field.label}</label>
      <div className={`flex min-h-11 items-center rounded-lg border bg-gh-field px-3 text-sm transition-colors duration-150 ${wrong ? 'border-gh-red' : 'border-gh-edge focus-within:border-gh-accent'}`}>
        {field.unit === '£' && <span className="text-gh-muted">£</span>}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={field.min}
          max={field.max}
          step={field.step}
          value={value}
          onChange={(e) => onChange(field.key, e.target.value)}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-range` : undefined}
          className="gh-num min-h-11 w-full min-w-0 bg-transparent px-1 text-gh-ink outline-none"
        />
        {field.unit !== '£' && <span className="text-gh-muted">{field.unit}</span>}
      </div>
      {wrong && <p id={`${id}-range`} className={`mt-1 text-xs text-gh-red ${inline ? 'col-span-2 text-right' : ''}`}>Enter {range}</p>}
    </div>
  )
}

// Why it isn't sooner.
function reason(estimate, road, settings) {
  const { ready, now, waitingFor, loanFrees } = estimate
  if (ready === 0) return 'You have the deposit, and the monthly sums work.'
  if (waitingFor === 'deposit') return `Waiting for the deposit: ${gbp(road.need - road.saved)} to go.`
  const short = now.left < 1 ? `You'd be ${gbp(Math.max(1, -now.left))} a month short if you bought today.` : 'The monthly sums stop working as your savings fall.'
  return loanFrees ? `${short} Your last car loan payment in ${monthText(settings.loanEnds)} frees up ${gbp(loanFrees)}.` : short
}

function Estimate({ title, estimate, road, settings }) {
  const { ready, then } = estimate
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-gh-muted">{title}</h3>
      <div className="gh-figure mt-1.5 text-[44px] leading-[0.95] text-gh-ink uppercase sm:text-[52px]">
        {ready == null ? 'Not yet' : ready === 0 ? 'Ready now' : monthText(then.month)}
      </div>
      <p className="mt-2 text-sm font-semibold text-gh-soft">
        {ready == null ? 'Not within 10 years on these numbers' : `${ready === 0 ? '' : `${fromNow(ready)}, with `}${gbp(then.left)} a month left over`}
      </p>
      <p className="mt-1 max-w-[46ch] text-[13px] text-gh-muted">{reason(estimate, road, settings)}</p>
    </div>
  )
}

// The month's money in the house, in the month each estimate lands on (or today, if it never does).
function MonthTable({ road, settings }) {
  const a = road.withLodger
  const b = road.alone
  const when = (e) => (e.ready ? new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${e.then.month}-01T00:00:00Z`)) : 'Today')
  const rows = [
    ['Take-home pay', (t) => t.pay],
    settings.countBonuses && ['Bonuses, spread out', (t) => t.bonuses],
    ['Lodger', (t) => t.lodger],
    ['Mortgage', (t) => -t.mortgage],
    ['Bills', (t) => -t.bills],
    ['Fixed costs, no rent', (t) => -t.fixed],
    ['Usual spending', (t) => -t.spending],
  ].filter(Boolean)
  const cell = 'gh-num py-2 pl-3 text-right whitespace-nowrap'
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-sm font-semibold text-gh-muted">Each month in the house</caption>
      <thead>
        <tr className="text-xs text-gh-muted">
          <td />
          {[['With a lodger', a], ['On your own', b]].map(([label, e]) => (
            <th key={label} scope="col" className="pb-2 pl-3 text-right font-semibold">
              {label}
              <span className="block font-normal text-gh-faint">{when(e)}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-gh-divider border-t border-gh-line">
        {rows.map(([label, value]) => (
          <tr key={label}>
            <th scope="row" className="py-2 text-left font-normal text-gh-soft">{label}</th>
            <td className={`${cell} text-gh-ink`}>{less(value(a.then))}</td>
            <td className={`${cell} text-gh-ink`}>{less(value(b.then))}</td>
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t border-gh-line">
        <tr className="font-bold">
          <th scope="row" className="py-2.5 text-left text-gh-ink">Left over</th>
          {[a, b].map((e, i) => (
            <td key={i} className={`${cell} ${e.then.left > 0 ? 'text-gh-green' : 'text-gh-red'}`}>{e.then.left > 0 && '+'}{less(e.then.left)}</td>
          ))}
        </tr>
        <tr className="text-xs text-gh-faint">
          <th scope="row" className="text-left font-normal">Deposit put down</th>
          {[a, b].map((e, i) => <td key={i} className="gh-num pl-3 text-right">{gbp(e.then.deposit)}</td>)}
        </tr>
      </tfoot>
    </table>
  )
}

// The same sums at other prices: how much more you need to save, and when it works with a lodger and on your own.
// Tapping a price uses it in the rest of the card.
function PriceTable({ values, pots, fixedCosts, spending, today, onPick }) {
  const prices = [...new Set([...PRICES, values.price])].sort((a, b) => a - b)
  const cell = 'gh-num py-2 pl-2 text-right align-top whitespace-nowrap sm:pl-3'
  return (
    <table className="w-full text-sm">
      <caption className="mb-2 text-left text-sm font-semibold text-gh-muted">Compare prices</caption>
      <thead>
        <tr className="text-xs text-gh-muted">
          <th scope="col" className="pb-2 text-left font-semibold">House price</th>
          <th scope="col" className="pb-2 pl-2 text-right font-semibold sm:pl-3">Still to save</th>
          <th scope="col" className="pb-2 pl-2 text-right font-semibold sm:pl-3">With a lodger</th>
          <th scope="col" className="pb-2 pl-2 text-right font-semibold sm:pl-3">On your own</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gh-divider border-t border-gh-line">
        {prices.map((price) => {
          const r = roadToHouse({ settings: { ...values, price }, pots, fixedCosts, spending, today })
          const on = price === values.price
          const short = r.alone.ready !== 0 && r.alone.waitingFor === 'month' && r.alone.now.left < 1 ? -r.alone.now.left : null
          return (
            <tr key={price} className={on ? 'bg-gh-hover' : 'gh-row'}>
              <th scope="row" className="py-0 text-left align-top font-normal">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick(price)}
                  className={`gh-num min-h-11 w-full cursor-pointer rounded-md px-1.5 text-left sm:px-2 ${on ? 'font-bold text-gh-accent' : 'gh-quiet text-gh-soft'}`}
                >
                  {gbp(price)}
                </button>
              </th>
              <td className={`${cell} py-3`}>{r.saved >= r.need ? <span className="text-gh-green">Saved</span> : <span className="text-gh-ink">{gbp(r.need - r.saved)}</span>}</td>
              <td className={`${cell} py-3 text-gh-ink`}>{readyText(r.withLodger)}</td>
              <td className={`${cell} py-3 pr-1.5 text-gh-ink sm:pr-2`}>
                {readyText(r.alone)}
                {short != null && <span className="block text-xs text-gh-faint">{gbp(Math.max(1, short))} <span className="max-sm:hidden">a month </span>short now</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// How close you are to buying: the first month it works with a lodger and on your own, from your pots, your usual
// spending and your salary. The numbers change the dates as you type, and stay once saved.
export default function RoadToHouseCard({ plan, pots, fixedCosts, spending, averageFor, today }) {
  const [draft, setDraft] = useState(null) // what you've typed, until it's saved
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const monthId = useId()

  const typed = draft ?? plan.settings
  const { values, wrong } = draft ? readHouse(draft, plan.settings) : { values: plan.settings, wrong: [] }
  const change = (key, value) => {
    setSaveError(null)
    setDraft({ ...typed, [key]: value })
  }
  const undo = () => {
    setSaveError(null)
    setDraft(null)
  }
  const save = async (e) => {
    e.preventDefault()
    if (!draft || wrong.length || JSON.stringify(values) === JSON.stringify(plan.settings)) return
    setSaving(true)
    setSaveError(null)
    try {
      await plan.save(values)
      setDraft(null)
    } catch (err) {
      setSaveError(`Couldn't save: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  if (spending == null) {
    return (
      <Card title="Road to house">
        <Note>Shows once you have a finished month of spending in.</Note>
      </Card>
    )
  }

  const road = roadToHouse({ settings: values, pots, fixedCosts, spending, today })
  const average = averageFor(pots.filter((p) => potCounts(p, values.pots)).map((p) => p.id))
  const done = Math.min(1, Math.max(0, road.saved / road.need))
  const dirty = draft != null && (wrong.length > 0 || JSON.stringify(values) !== JSON.stringify(plan.settings))
  const buttons = dirty && (
    <div className="flex gap-2">
      <MainButton type="submit" disabled={saving || wrong.length > 0 || plan.error != null} className="min-h-11">{saving ? 'Saving…' : 'Save'}</MainButton>
      <GhostButton onClick={undo} disabled={saving} className="min-h-11">Undo</GhostButton>
    </div>
  )

  return (
    <Card>
      <form onSubmit={save}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <h2 className="gh-display text-[26px] leading-none font-extrabold sm:pt-2.5">Road to house</h2>
          <div className="flex flex-wrap items-start gap-2">
            <HouseField inline field={SALARY} value={typed.salary} wrong={wrong.includes('salary')} onChange={change} />
            <HouseField inline field={PRICE} value={typed.price} wrong={wrong.includes('price')} onChange={change} />
            <GhostButton onClick={() => setOpen((o) => !o)} aria-expanded={open} className="min-h-11">{open ? 'Hide numbers' : 'More numbers'}</GhostButton>
            {!open && buttons}
          </div>
        </div>

        {open && (
          <div className="mt-5 border-t border-gh-line pt-5">
            <div className="grid grid-cols-2 items-end gap-x-4 gap-y-4 sm:gap-x-5 lg:grid-cols-4">
              {OTHERS.map((f) => <HouseField key={f.key} field={f} value={typed[f.key]} wrong={wrong.includes(f.key)} onChange={change} />)}
              {road.hasCarLoan && (
                <div className="min-w-0">
                  <label htmlFor={monthId} className="mb-1.5 block text-[13px] text-gh-muted">Last car loan payment</label>
                  <input id={monthId} type="month" value={typed.loanEnds} onChange={(e) => change('loanEnds', e.target.value)} aria-invalid={wrong.includes('loanEnds')} className={`${inputClass} gh-num`} />
                </div>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
              <fieldset>
                <legend className="mb-1.5 text-[13px] text-gh-muted">Pots that count</legend>
                <div className="flex flex-wrap gap-2">
                  {pots.map((p) => {
                    const on = potCounts(p, values.pots)
                    return <PillButton key={p.id} on={on} onClick={() => change('pots', { ...values.pots, [p.id]: !on })} className="min-h-11">{p.name}</PillButton>
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1.5 text-[13px] text-gh-muted">Money left over</legend>
                <PillButton on={values.countBonuses} onClick={() => change('countBonuses', !values.countBonuses)} className="min-h-11">Count bonuses, spread over the year</PillButton>
              </fieldset>
            </div>
            {buttons && <div className="mt-5">{buttons}</div>}
          </div>
        )}
        {(saveError || plan.error) && <p role="alert" className="mt-3 text-[13px] text-gh-amber">{saveError ?? plan.error}</p>}
      </form>

      <div className="mt-6 grid grid-cols-1 gap-x-12 gap-y-8 border-t border-gh-line pt-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-8">
          <div className="grid grid-cols-1 gap-x-8 gap-y-7 sm:grid-cols-2">
            <Estimate title={`With a ${gbp(values.lodger)} a month lodger`} estimate={road.withLodger} road={road} settings={values} />
            <Estimate title="On your own" estimate={road.alone} road={road} settings={values} />
          </div>
          <div className="lg:mt-auto">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="text-sm font-semibold text-gh-muted">Saved for the house</h3>
              <span className="text-[13px] text-gh-muted">{road.saved >= road.need ? <span className="text-gh-green">Enough to get the mortgage</span> : `${Math.floor(done * 100)}% of ${gbp(road.need)}`}</span>
            </div>
            <div className="gh-figure mt-1 text-[32px] leading-none text-gh-ink">{gbp(road.saved)}</div>
            <div className="mt-3 h-1.5 rounded-[3px] bg-gh-line" role="img" aria-label={`${Math.floor(done * 100)}% of ${gbp(road.need)}`}>
              <div className={`h-full rounded-[3px] transition-[width] duration-200 ${done === 1 ? 'bg-gh-green' : 'bg-gh-accent'}`} style={{ width: `${done * 100}%` }} />
            </div>
            <p className="mt-2.5 text-[13px] text-gh-muted">
              A {gbp(values.price)} house needs a {gbp(road.needDeposit)} deposit on your salary, plus {gbp(values.keptBack)} for fees, furniture and emergencies.
            </p>
            <p className="mt-1 text-[13px] text-gh-muted">
              {road.adding.total > 0 ? <>Going up about {gbp(road.adding.total)} a month{road.adding.lisaBonus > 0 && <>, {gbp(road.adding.lisaBonus)} of it LISA bonus</>}.</> : 'Not going up: your usual spending takes all your pay.'}
              {average && <> You've put in {gbp(average.amount)} a month on average since {monthLong(average.since)}.</>}
            </p>
          </div>
        </div>
        <MonthTable road={road} settings={values} />
      </div>

      <div className="mt-8 border-t border-gh-line pt-6">
        <PriceTable values={values} pots={pots} fixedCosts={fixedCosts} spending={spending} today={today} onPick={(price) => change('price', String(price))} />
      </div>
    </Card>
  )
}
