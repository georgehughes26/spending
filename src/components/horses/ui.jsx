import { useState } from 'react'
import { C, useMoney } from '../greyhounds/ui'
import { silkUrl } from '../../lib/horses'

// The Horses page uses the Greyhounds page's pieces and look (../greyhounds/ui.jsx, index.css). These are
// the few a horse needs that a dog doesn't.

// The horse's silk (Sporting Life's image) with its saddle-cloth number in the corner, as a dog's trap colour and
// number. Without a silk (or one that won't load), the number in the square a dog's trap sits in, in the same
// footprint so names line up down a list. compact: the smaller size, for the pick cards.
export function Cloth({ cloth, silk, compact = false }) {
  const [broken, setBroken] = useState(null)
  const src = silkUrl(silk)
  const box = compact ? 'h-[25px] w-[34px]' : 'h-8 w-11'
  if (src && broken !== src) {
    return (
      <span role="img" aria-label={cloth ? `Silks, number ${cloth}` : 'Silks'} className={`relative mr-1 inline-flex shrink-0 items-center justify-center ${box}`}>
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(src)} className={`${box} object-contain`} />
        {cloth ? (
          <span
            className={`gh-num absolute -right-1 -bottom-1 inline-flex items-center justify-center rounded-[5px] bg-gh-ink px-1 font-bold text-[#0A0F1C] shadow-[0_0_0_2px_#111829] ${
              compact ? 'h-[15px] min-w-[15px] text-[10px]' : 'h-[17px] min-w-[17px] text-[11px]'
            }`}
          >
            {cloth}
          </span>
        ) : null}
      </span>
    )
  }
  const size = compact ? 24 : 28
  return (
    <span className={`mr-1 inline-flex shrink-0 items-center justify-center ${box}`} aria-hidden={cloth ? undefined : 'true'}>
      {cloth ? (
        <span
          role="img"
          aria-label={`Number ${cloth}`}
          className="gh-num inline-flex items-center justify-center rounded-[7px] bg-gh-divider text-sm font-bold text-gh-ink shadow-[inset_0_0_0_1px_rgb(255_255_255/0.10)]"
          style={{ width: size, height: size }}
        >
          {cloth}
        </span>
      ) : null}
    </span>
  )
}

// '1u e/w' (periwinkle) or '2u e/w' (amber), as the dogs' 1u and 2u.
export function EwPill({ stake }) {
  const two = Number(stake) >= 2
  return (
    <span
      title={`${Number(stake)}u each-way: ${Number(stake)}u win and ${Number(stake)}u place`}
      className={`gh-num inline-block rounded-[7px] px-2 py-1 text-center text-xs font-bold whitespace-nowrap ${
        two
          ? 'bg-[rgb(245_184_65/0.16)] text-gh-amber shadow-[inset_0_0_0_1px_rgb(245_184_65/0.45)]'
          : 'bg-gh-accent/14 text-gh-accent-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-gh-accent)_40%,transparent)]'
      }`}
    >
      {Number(stake)}u e/w
    </span>
  )
}

// Confidence out of 10: the dogs' thin chance bar, filled a tenth a point, coloured by stake.
export function ConfidenceBar({ value, stake, className = 'w-[120px]' }) {
  if (value == null) {
    return (
      <span className={`flex items-center justify-end ${className}`}>
        <span className="gh-num text-[13px] text-gh-faint">–</span>
      </span>
    )
  }
  const fill = stake >= 2 ? C.accent : C.accentSoft
  return (
    <span className={`flex items-center gap-2.5 ${className}`} title={`Confidence ${value} out of 10`}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-[3px] bg-gh-line" aria-hidden="true">
        <span className="block h-1.5 rounded-[3px]" style={{ width: `${Math.min(10, value) * 10}%`, background: fill }} />
      </span>
      <span className="gh-num w-[22px] text-right text-[13px] font-semibold text-gh-soft">{value}</span>
    </span>
  )
}

// A pick's bet365 price through the day as a small line: higher is a bigger price. The snapshots it was picked at
// are dots. points: [{ v, mark }].
export function Sparkline({ points, width = 64, height = 20, label }) {
  if (points.length < 2) return <span className="inline-block shrink-0" style={{ width }} aria-hidden="true" />
  const vs = points.map((p) => p.v)
  const mx = Math.max(...vs)
  const mn = Math.min(...vs)
  const X = (i) => 2 + (i / (points.length - 1)) * (width - 4)
  const Y = (v) => height - 3 - ((v - mn) / (mx - mn || 1)) * (height - 6)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" role="img" aria-label={label}>
      <path d={d} fill="none" stroke={C.muted} strokeWidth="1.5" strokeLinejoin="round" />
      {points.map((p, i) => (p.mark ? <circle key={i} cx={X(i)} cy={Y(p.v)} r="2.5" fill={C.accent} /> : null))}
    </svg>
  )
}

const W = 600
const H = 170

// The dogs' running-profit chart: the chosen line bold periwinkle with a light fill, the others thinner, a dashed
// zero line, and the point under the pointer named above it. lines: [{ name, values, color }], the first the main
// one; labels name each point. after: words after the main figure (' total'). grow: fill the height left in a
// flex column (the Bet Tracker's headline), never shorter than usual.
export function LineChart({ lines, labels, xLabels, label, fill = true, grow = false, after = '' }) {
  const { pl } = useMoney()
  const [hover, setHover] = useState(null)
  const main = lines[0]
  const n = main.values.length
  const vals = [...lines.flatMap((l) => l.values.filter((v) => v != null)), 0]
  const mx = Math.max(...vals)
  const mn = Math.min(...vals)
  const X = (i) => (n <= 1 ? W / 2 : (i / (n - 1)) * W)
  const Y = (v) => 160 - ((v - mn) / (mx - mn || 1)) * 150
  const path = (a) => a.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ')
  const line = path(main.values)
  const area = fill && n > 1 ? `${line} L${W} ${Y(0).toFixed(1)} L0 ${Y(0).toFixed(1)} Z` : ''
  const h = hover != null && hover < n ? hover : n - 1
  const at = main.values[h]
  const others = lines.slice(1).filter((l) => l.values[h] != null)

  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (n > 1 && r.width > 0) setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))))
  }

  return (
    <div className={grow ? 'mt-5 flex flex-1 flex-col' : 'mt-5'}>
      <div className="gh-num h-[22px] truncate text-[13px] text-gh-soft" aria-live="polite">
        {at != null && (
          <>
            {labels[h]} · {lines.length > 1 && main.name ? `${main.name} ` : ''}
            {pl(at)}
            {after}
            {others.map((o) => ` · ${o.name} ${pl(o.values[h])}`).join('')}
          </>
        )}
      </div>
      <div className={grow ? 'relative min-h-[190px] flex-1' : 'relative h-[190px]'}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className={`block h-full w-full touch-pan-y ${grow ? 'absolute inset-0' : ''}`}
          role="img"
          aria-label={label}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setHover(null)}
        >
          <line x1="0" x2={W} y1={Y(0)} y2={Y(0)} stroke="#2A3550" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          {area && <path d={area} fill="rgb(255 122 69 / 0.10)" />}
          {n > 1 &&
            lines.slice(1).map((l) => (
              <path key={l.name} d={path(l.values.map((v) => v ?? 0))} fill="none" stroke={l.color ?? '#3A4664'} strokeWidth="2" vectorEffect="non-scaling-stroke" />
            ))}
          {n > 1 && <path d={line} fill="none" stroke={main.color ?? C.accent} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        </svg>
        {at != null && (
          <span
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-gh-panel"
            style={{ left: `${(X(h) / W) * 100}%`, top: `${(Y(at) / H) * 100}%`, background: main.color ?? C.accent }}
            aria-hidden="true"
          />
        )}
      </div>
      <div className="mt-2 flex justify-between text-xs text-gh-faint">
        {xLabels.map((x, i) => <span key={i}>{x}</span>)}
      </div>
    </div>
  )
}

// A small key for a chart with more than one line.
export function Legend({ items }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-gh-muted">
      {items.map((it) => (
        <span key={it.name} className="flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded-full" style={{ background: it.color }} aria-hidden="true" />
          {it.name}
        </span>
      ))}
    </div>
  )
}
