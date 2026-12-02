export const chartTheme = {
  accent: '#10b981',
  missed: '#d97706',
  // Deep, REM, light: one colour in three strengths, strongest for deep.
  sleep: ['#a7f3d0', '#10b981', '#047857'],
  muted: '#71717a',
  axis: '#a1a1aa',
  grid: 'rgba(255,255,255,0.08)',
  ink: '#f4f4f5',
  surface: '#141f18',
  weekend: 'rgba(255,255,255,0.05)',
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

export const axisTick = (t) => ({ fontSize: 12, fill: t.axis })
