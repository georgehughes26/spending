import { useState } from 'react'
import { CardLabel, Segmented } from '../greyhounds/ui'
import { FIELD } from '../bets/look'

const WATER_STEPS = [
  { label: '400 ml', ml: 400 },
  { label: 'Pint', ml: 568 },
  { label: 'Owala', ml: 710 }, // the 24 oz bottle
]

// This device's taps today and yesterday, so the minus button takes off
// exactly what was last added, even after the page reloads.
const TAPS_KEY = 'health_water_taps'
function readTaps() {
  try {
    return JSON.parse(localStorage.getItem(TAPS_KEY)) ?? {}
  } catch {
    return {}
  }
}

const litres = (ml) => `${(ml / 1000).toFixed(2).replace(/0$/, '')} L`

// How far through a day's target, as the dogs' thin chance bar.
function Meter({ label, value, target, text }) {
  const pct = target > 0 ? Math.max(0, Math.min(100, ((value ?? 0) / target) * 100)) : 0
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="text-[#9BA1AE]">{label}</span>
        <span className="gh-num font-semibold">{text}</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-[3px] bg-[rgb(142_162_255/0.14)]"
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full rounded-[3px] bg-[#8EA2FF] transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export default function TodayCard({ today, yesterday, days, settings, onWater, onWaist }) {
  const [which, setWhich] = useState('today')
  const [waist, setWaist] = useState('')
  const [error, setError] = useState(null)
  const [taps, setTaps] = useState(readTaps)
  const date = which === 'today' ? today : yesterday
  const day = days.find((d) => d.date === date) ?? {}
  const water = Number(day.water_ml) || 0
  const kcalTarget = Number(day.kcal_target ?? settings.kcal_target)
  const takeOff = taps[date]?.at(-1) ?? WATER_STEPS[0].ml

  const attempt = async (fn) => {
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    }
  }

  const changeWater = (ml) =>
    attempt(async () => {
      await onWater(date, ml)
      setTaps((all) => {
        const list = all[date] ?? []
        const kept = { [today]: all[today] ?? [], [yesterday]: all[yesterday] ?? [], [date]: ml > 0 ? [...list, ml] : list.slice(0, -1) }
        try {
          localStorage.setItem(TAPS_KEY, JSON.stringify(kept))
        } catch {
          // Storage is full or blocked: the minus button still works until a reload.
        }
        return kept
      })
    })

  const saveWaist = (e) => {
    e.preventDefault()
    if (!(Number(waist) > 0)) return
    attempt(async () => {
      await onWaist(date, Number(waist))
      setWaist('')
    })
  }

  return (
    <section aria-label="Log" className="flex flex-1 flex-col rounded-2xl border border-[#2A3150] bg-[linear-gradient(160deg,#1A1F33_0%,#111318_70%)] p-[22px]">
      <CardLabel tone="accent" as="h2">Log</CardLabel>
      <div className="mt-3.5 flex">
        <Segmented
          small
          label="Day to log"
          value={which}
          onChange={setWhich}
          items={[{ value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }]}
        />
      </div>

      <div className="mt-5 flex flex-col gap-5">
        <div>
          <Meter label="Water" value={water} target={Number(settings.water_target_ml)} text={`${litres(water)} of ${litres(Number(settings.water_target_ml))}`} />
          <div className="mt-3 grid grid-cols-4 gap-2">
            {WATER_STEPS.map(({ label, ml }) => (
              <button
                key={label}
                type="button"
                aria-label={`Add ${ml} ml`}
                onClick={() => changeWater(ml)}
                className="min-h-12 cursor-pointer rounded-[10px] bg-[rgb(142_162_255/0.12)] px-1 text-sm font-semibold text-[#C9D3FF] shadow-[inset_0_0_0_1px_rgb(142_162_255/0.32)] transition-colors duration-150 hover:bg-[rgb(142_162_255/0.22)]"
              >
                <span className="block leading-tight">+{label}</span>
                {label !== `${ml} ml` && <span className="gh-num block text-[11px] leading-tight font-medium text-[#8EA2FF]">{ml} ml</span>}
              </button>
            ))}
            <button
              type="button"
              aria-label={`Take off ${takeOff} ml`}
              disabled={water === 0}
              onClick={() => changeWater(-takeOff)}
              className="gh-quiet gh-num min-h-12 cursor-pointer rounded-[10px] border border-[#2A3150] text-sm font-semibold text-[#9BA1AE] transition-colors duration-150 hover:bg-[rgb(255_255_255/0.04)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              −{takeOff}
            </button>
          </div>
        </div>
        <Meter label="Calories" value={Number(day.kcal) || 0} target={kcalTarget} text={`${(Number(day.kcal) || 0).toLocaleString('en-GB')} of ${kcalTarget.toLocaleString('en-GB')}`} />
        <Meter label="Protein" value={Number(day.protein_g) || 0} target={Number(settings.protein_target)} text={`${Number(day.protein_g) || 0} of ${Number(settings.protein_target)} g`} />
        <form onSubmit={saveWaist} className="flex items-end gap-2 border-t border-[rgb(42_49_80/0.8)] pt-5">
          <label className="min-w-0 flex-1">
            <span className="mb-1.5 block text-[13px] text-[#9BA1AE]">Waist in cm{day.waist_cm ? ` (saved: ${Number(day.waist_cm)})` : ', on Sundays'}</span>
            <input type="number" inputMode="decimal" min="40" max="200" step="0.1" value={waist} onChange={(e) => setWaist(e.target.value)} className={FIELD} />
          </label>
          <button
            type="submit"
            disabled={!(Number(waist) > 0)}
            className="min-h-11 cursor-pointer rounded-[10px] border border-[#8EA2FF] bg-[rgb(142_162_255/0.12)] px-4 text-sm font-semibold text-[#E8EAF0] transition-colors duration-150 hover:bg-[rgb(142_162_255/0.22)] disabled:cursor-not-allowed disabled:border-[#262A34] disabled:bg-transparent disabled:text-[#6E7584]"
          >
            Save
          </button>
        </form>
        {error && <p className="text-[13px] text-[#FF7A7A]">{error}</p>}
      </div>
    </section>
  )
}
