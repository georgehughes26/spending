import { C } from '../greyhounds/ui'

// Chart colours in the app's look (index.css). Each area's kit colour is the measure (sky blue for Money, lilac
// for Health, gold for Reselling), red a missed target or a loss, green a profit, amber a warning or a night out,
// grey a goal not hit; the targets, goals and plans are drawn in the muted grey. chartTheme is Money's.
export const AREA = { money: '#59B7FF', resale: '#F3B63F', health: '#B794FF', betting: '#FF7A45' }

export const chartTheme = {
  accent: AREA.money,
  good: C.green,
  missed: C.red,
  caution: C.amber,
  // Deep, REM, light: the kit colour at three strengths, strongest for deep.
  sleep: [AREA.money, 'rgb(89 183 255 / 0.6)', 'rgb(89 183 255 / 0.32)'],
  muted: C.rest,
  line: C.muted,
  axis: C.muted,
  grid: '#1B2439',
  ink: C.text,
  surface: '#111829',
  weekend: 'rgb(255 255 255 / 0.035)',
}

// The Health page's charts, in its lilac; the Reselling chart, in its gold.
export const healthTheme = { ...chartTheme, accent: AREA.health, sleep: [AREA.health, 'rgb(183 148 255 / 0.6)', 'rgb(183 148 255 / 0.32)'] }
export const resaleTheme = { ...chartTheme, accent: AREA.resale }

// Axis numbers and the figures printed on bars.
export const tick = { fontSize: 12, fill: C.faint }
export const axisTick = () => tick
export const barLabel = {
  fontSize: 11,
  fontWeight: 600,
  fontFamily: "'Sofia Sans', ui-sans-serif, sans-serif",
  fill: C.soft,
  stroke: chartTheme.surface,
  strokeWidth: 4,
  paintOrder: 'stroke',
}

// Evenly spaced, round axis numbers covering min to max in about `count` steps.
export function niceTicks(min, max, count = 4) {
  const rough = Math.max(max - min, 0.1) / count
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((s) => s >= rough - 1e-9)
  const start = Math.floor(min / step + 1e-9)
  const end = Math.ceil(max / step - 1e-9)
  return Array.from({ length: end - start + 1 }, (_, i) => Number(((start + i) * step).toFixed(6)))
}
