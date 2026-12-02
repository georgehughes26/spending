import { useState } from 'react'
import { motion } from 'framer-motion'
import Card from '../Card'
import ProgressBar from '../ProgressBar'
import { tapScale } from '../motion'
import { GhostButton, inputClass } from './parts'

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

function Progress({ label, value, target, text }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-zinc-600 dark:text-zinc-400">{label}</span>
        <span className="font-medium text-zinc-900 dark:text-zinc-100">{text}</span>
      </div>
      <ProgressBar value={target > 0 ? ((value ?? 0) / target) * 100 : 0} />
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
    <Card title="Log" className="h-full">
      <div className="mb-4 grid grid-cols-2 gap-2">
        {['today', 'yesterday'].map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={which === k}
            onClick={() => setWhich(k)}
            className={`min-h-11 cursor-pointer rounded-lg border text-sm font-medium capitalize ${
              which === k
                ? 'border-pink-600 text-pink-700 dark:border-emerald-400 dark:text-emerald-400'
                : 'border-zinc-300 text-zinc-600 dark:border-white/15 dark:text-zinc-400'
            }`}
          >
            {k}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-4">
        <div>
          <Progress label="Water" value={water} target={Number(settings.water_target_ml)} text={`${litres(water)} of ${litres(Number(settings.water_target_ml))}`} />
          <div className="mt-3 grid grid-cols-4 gap-2">
            {WATER_STEPS.map(({ label, ml }) => (
              <motion.button
                {...tapScale}
                key={label}
                type="button"
                aria-label={`Add ${ml} ml`}
                onClick={() => changeWater(ml)}
                className="min-h-12 cursor-pointer rounded-lg bg-pink-100 text-sm font-medium text-pink-800 transition-colors duration-150 hover:bg-pink-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
              >
                <span className="block leading-tight">+{label}</span>
                {label !== `${ml} ml` && <span className="block text-xs leading-tight font-normal">{ml} ml</span>}
              </motion.button>
            ))}
            <motion.button
              {...tapScale}
              type="button"
              aria-label={`Take off ${takeOff} ml`}
              disabled={water === 0}
              onClick={() => changeWater(-takeOff)}
              className="min-h-12 cursor-pointer rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 transition-colors duration-150 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/15 dark:text-zinc-300 dark:hover:bg-white/5"
            >
              −{takeOff}
            </motion.button>
          </div>
        </div>
        <Progress label="Calories" value={Number(day.kcal) || 0} target={kcalTarget} text={`${(Number(day.kcal) || 0).toLocaleString('en-GB')} of ${kcalTarget.toLocaleString('en-GB')}`} />
        <Progress label="Protein" value={Number(day.protein_g) || 0} target={Number(settings.protein_target)} text={`${Number(day.protein_g) || 0} of ${Number(settings.protein_target)} g`} />
        <form onSubmit={saveWaist} className="flex items-end gap-2">
          <label className="min-w-0 flex-1 text-sm">
            <span className="mb-1 block text-zinc-600 dark:text-zinc-400">Waist in cm{day.waist_cm ? ` (saved: ${Number(day.waist_cm)})` : ', on Sundays'}</span>
            <input type="number" inputMode="decimal" min="40" max="200" step="0.1" value={waist} onChange={(e) => setWaist(e.target.value)} className={inputClass} />
          </label>
          <GhostButton type="submit" disabled={!(Number(waist) > 0)}>Save</GhostButton>
        </form>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Card>
  )
}
