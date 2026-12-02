// Missed-target marks are amber, not red: red is too close to this app's pink
// to tell apart on a chart. Both pairs pass the colour-blind check.
export function chartTheme(theme) {
  const dark = theme === 'dark'
  return {
    accent: dark ? '#10b981' : '#db2777',
    missed: '#d97706',
    // Deep, REM, light: one colour in three strengths, strongest for deep.
    sleep: dark ? ['#a7f3d0', '#10b981', '#047857'] : ['#831843', '#db2777', '#f472b6'],
    muted: dark ? '#71717a' : '#a1a1aa',
    axis: dark ? '#a1a1aa' : '#71717a',
    grid: dark ? 'rgba(255,255,255,0.08)' : '#e4e4e7',
    ink: dark ? '#f4f4f5' : '#27272a',
    surface: dark ? '#141f18' : '#ffffff',
    weekend: dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
  }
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
