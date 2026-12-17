import { createContext, useContext } from 'react'

// The pieces the Greyhounds page is built from (GREYHOUNDS_UI_HANDOVER.md). Colours live here and in index.css.
export const C = {
  text: '#F4EEE2',
  muted: '#A6AEC2',
  faint: '#7C85A0',
  soft: '#D8D3C8',
  accent: '#FF7A45',
  accentSoft: '#FFA47F',
  label: '#FFA47F',
  amber: '#F5B841',
  amberText: '#F5B841',
  green: '#46D39A',
  red: '#FF6470',
  rest: '#56617E',
  track: '#222C44',
}

// ---- units or £: the page-wide switch on the Bets tab, and the "£ a unit" setting

const Money = createContext({ on: false, size: 10 })
export const MoneyProvider = Money.Provider
const twoDp = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const upTo2 = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 })

// pl(+1.2) -> '+1.20u' or '+£12.00'; pl(null) -> '—'. stake(10) -> '10u' or '£100'.
export function useMoney() {
  const m = useContext(Money)
  const pl = (u) => {
    if (u == null) return '—'
    const v = Math.round((m.on ? u * m.size : u) * 100) / 100
    const sign = v > 0 ? '+' : v < 0 ? '−' : ''
    return m.on ? `${sign}£${twoDp.format(Math.abs(v))}` : `${sign}${twoDp.format(Math.abs(v))}u`
  }
  const stake = (u) => (m.on ? `£${upTo2.format(u * m.size)}` : `${upTo2.format(u)}u`)
  return { ...m, pl, stake }
}

// Green for a profit (or level), red for a loss, faint before there's anything.
export const plColor = (u) => (u == null ? C.faint : u >= 0 ? C.green : C.red)

// ---- surfaces

export function Panel({ as: Tag = 'section', className = '', children, ...rest }) {
  return (
    <Tag className={`min-w-0 rounded-2xl border border-gh-line bg-gh-panel ${className}`} {...rest}>
      {children}
    </Tag>
  )
}

// The page's headline block on its area's kit colour, navy text (index.css gh-plate).
export function Plate({ as: Tag = 'section', className = '', children, ...rest }) {
  return (
    <Tag className={`gh-plate min-w-0 rounded-2xl ${className}`} {...rest}>
      {children}
    </Tag>
  )
}

// The small uppercase title a side card or How-it-works card carries.
export function CardLabel({ children, tone = 'muted', as: Tag = 'h2' }) {
  return (
    <Tag className={`font-display text-sm leading-none font-bold tracking-[0.06em] uppercase ${tone === 'accent' ? 'text-gh-accent-soft' : 'text-gh-muted'}`}>
      {children}
    </Tag>
  )
}

// `wide`: a longer label, so it stays on one line.
export function Tile({ label, value, color, note, wide = false }) {
  return (
    <div className={`min-w-0 rounded-xl border border-gh-line bg-gh-inset px-3.5 py-3 ${wide ? 'flex-[1.6_1_190px]' : 'flex-[1_1_120px]'}`}>
      <div className="text-xs text-gh-muted">{label}</div>
      <div className="gh-num mt-1 truncate text-xl font-semibold" style={{ color: color ?? C.text }}>{value}</div>
      {note && <div className="mt-0.5 truncate text-xs text-gh-faint">{note}</div>}
    </div>
  )
}

// ---- traps, stakes, results

// The real racing jackets: 28px squares, the number always on them.
const TRAPS = {
  1: { background: '#E53935', color: '#fff' },
  2: { background: '#1E66F5', color: '#fff' },
  3: { background: '#F4F5F7', color: '#111' },
  4: { background: '#111', color: '#fff' },
  5: { background: '#F28C28', color: '#111' },
  6: { background: 'repeating-linear-gradient(90deg,#111 0 5px,#f4f5f7 5px 10px)', color: '#E53935' },
}

export function Trap({ trap, size = 28 }) {
  if (!trap) return <span className="inline-block shrink-0" style={{ width: size }} aria-hidden="true" />
  const t = TRAPS[trap] ?? { background: '#2E3A58', color: C.text }
  return (
    <span
      role="img"
      aria-label={`Trap ${trap}`}
      className="gh-num inline-flex shrink-0 items-center justify-center rounded-[7px] text-sm font-bold shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)]"
      style={{ width: size, height: size, ...t }}
    >
      {/* stripes: the red number sits on a white patch so it can be read */}
      {trap === 6 ? <span className="rounded-[3px] bg-[#F4F5F7] px-[3px] leading-[17px]">6</span> : trap}
    </span>
  )
}

export function StakePill({ stake }) {
  const two = Number(stake) >= 2
  return (
    <span
      className={`gh-num inline-block min-w-[34px] rounded-[7px] px-2 py-1 text-center text-xs font-bold ${
        two
          ? 'bg-[rgb(245_184_65/0.16)] text-gh-amber shadow-[inset_0_0_0_1px_rgb(245_184_65/0.45)]'
          : 'bg-gh-accent/14 text-gh-accent-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-gh-accent)_40%,transparent)]'
      }`}
    >
      {Number(stake)}u
    </span>
  )
}

const PILLS = {
  won: 'bg-[rgb(70_211_154/0.12)] text-gh-green',
  lost: 'bg-[rgb(255_100_112/0.10)] text-gh-red',
  placed: 'bg-gh-accent/12 text-gh-accent-soft', // horses: the place part paid
  due: 'bg-[rgb(245_184_65/0.12)] text-gh-amber',
  run: 'bg-gh-hover text-gh-muted',
  off: 'bg-gh-hover text-gh-faint',
}

// Won / Lost / To run / Result due / Skipped: always a word, never colour alone.
export function StatusPill({ tone, children }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-[5px] text-xs font-semibold whitespace-nowrap ${PILLS[tone] ?? PILLS.run}`}>
      {children}
    </span>
  )
}

// A thin bar and the number beside it. The bar is coloured by stake for our bets, grey for the rest.
export function ChanceBar({ chance, stake, className = 'w-[120px]' }) {
  if (chance == null) {
    return (
      <span className={`flex items-center justify-end ${className}`}>
        <span className="gh-num text-[13px] text-gh-faint">–</span>
      </span>
    )
  }
  const fill = stake >= 2 ? C.accent : stake >= 1 ? C.accentSoft : C.rest
  return (
    <span className={`flex items-center gap-2.5 ${className}`} title={`Win chance ${chance}`}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-[3px] bg-gh-line" aria-hidden="true">
        <span className="block h-1.5 rounded-[3px]" style={{ width: `${Math.min(100, chance * 1.6)}%`, background: fill }} />
      </span>
      <span className="gh-num w-[22px] text-right text-[13px] font-semibold text-gh-soft">{chance}</span>
    </span>
  )
}

// ---- controls

// The light-pill segmented control: the page's tabs and the headline's Live | 2026 test switch.
export function Segmented({ items, value, onChange, label, tabs = false, small = false }) {
  return (
    <div
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      className={`flex flex-wrap gap-1 border border-gh-line ${small ? 'rounded-[9px] bg-gh-field p-[3px]' : 'rounded-[10px] bg-gh-inset p-1'}`}
    >
      {items.map((it) => {
        const on = it.value === value
        return (
          <button
            key={it.value}
            type="button"
            role={tabs ? 'tab' : undefined}
            aria-selected={tabs ? on : undefined}
            aria-pressed={tabs ? undefined : on}
            onClick={() => onChange(it.value)}
            className={`min-h-9 cursor-pointer rounded-[7px] px-3.5 text-sm whitespace-nowrap ${
              on ? 'bg-gh-accent font-bold text-gh-on-accent' : 'gh-quiet font-medium text-gh-muted'
            }`}
          >
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

// A rounded pill button with a periwinkle ring when on: the price switch and the £ switch.
export function PillButton({ on, onClick, children, className = '', ...rest }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-9 cursor-pointer rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap ${
        on ? 'border-gh-accent bg-gh-accent/12 text-gh-ink' : 'gh-quiet border-gh-edge text-gh-muted'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

// A square-ish chip: day buttons and the race filters.
export function Chip({ on, onClick, children, ...rest }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-9 cursor-pointer rounded-lg border px-3 text-[13px] font-semibold whitespace-nowrap ${
        on ? 'border-[#3A4664] bg-gh-divider text-gh-ink' : 'gh-quiet border-gh-line text-gh-muted'
      }`}
      {...rest}
    >
      {children}
    </button>
  )
}

// Column headings above a list (wide screens only: on a phone each row labels itself).
export function ColumnHeads({ children }) {
  return (
    <div className="hidden items-center gap-4 border-t border-gh-divider px-6 py-2 text-xs font-semibold text-gh-faint md:flex" aria-hidden="true">
      {children}
    </div>
  )
}
