import { C } from '../greyhounds/ui'

// Chart colours in the app's look (index.css), for the Health page's charts and the dashboard's. Periwinkle is the
// measure, red a missed target or a loss, green a profit, amber a warning or a night out, grey a goal not hit; the
// targets, goals and plans are drawn in the muted grey.
export const chartTheme = {
  accent: C.accent,
  good: C.green,
  missed: C.red,
  caution: C.amber,
  // Deep, REM, light: the periwinkle at three strengths, strongest for deep.
  sleep: [C.accent, 'rgb(142 162 255 / 0.6)', 'rgb(142 162 255 / 0.32)'],
  muted: C.rest,
  line: C.muted,
  axis: C.muted,
  grid: '#1A1D24',
  ink: C.text,
  surface: '#111318',
  weekend: 'rgb(255 255 255 / 0.035)',
}

// Axis numbers and the figures printed on bars.
export const tick = { fontSize: 12, fill: C.faint }
export const axisTick = () => tick
export const barLabel = {
  fontSize: 11,
  fontWeight: 600,
  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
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
