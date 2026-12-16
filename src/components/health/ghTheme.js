import { C } from '../greyhounds/ui'

// The Health page's charts in the Greyhounds page's look (./look.jsx has the rest). The dashboard still uses
// ./chartTheme, so that keeps the rest of the app's look.

// Chart colours. Periwinkle is the measure, red a missed target, amber a night out, grey a goal not hit; the
// targets, goals and the plan are drawn in the muted grey.
export const T = {
  accent: C.accent,
  missed: C.red,
  caution: C.amber,
  // Deep, REM, light: the periwinkle at three strengths, strongest for deep.
  sleep: [C.accent, 'rgb(142 162 255 / 0.6)', 'rgb(142 162 255 / 0.32)'],
  muted: C.rest,
  line: C.muted,
  grid: '#1A1D24',
  ink: C.text,
  surface: '#111318',
  weekend: 'rgb(255 255 255 / 0.035)',
}

// Axis numbers and the figures printed on bars.
export const tick = { fontSize: 12, fill: C.faint }
export const barLabel = {
  fontSize: 11,
  fontWeight: 600,
  fontFamily: "'JetBrains Mono', ui-monospace, monospace",
  fill: C.soft,
  stroke: T.surface,
  strokeWidth: 4,
  paintOrder: 'stroke',
}
