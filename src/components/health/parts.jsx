import { MainButton, Modal } from '../bets/parts'

// Form and chart pieces in the app's look (index.css), shared by the Health page, the dashboard, Payments and the
// bank card. Buttons and the pop-up are the Bet Tracker's (../bets/parts).
export { MainButton, Modal }

export const inputClass =
  'min-h-11 w-full min-w-0 rounded-lg border border-gh-edge bg-gh-field px-3 text-sm text-gh-ink outline-none transition-colors duration-150 [color-scheme:dark] focus:border-gh-accent'

// The note under a Card's title.
export function Note({ children }) {
  return <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">{children}</p>
}

export function Strong({ children }) {
  return <span className="gh-num font-semibold text-gh-ink">{children}</span>
}

export function TooltipBox({ title, lines }) {
  return (
    <div className="rounded-[10px] border border-gh-edge bg-gh-inset px-3 py-2 text-xs shadow-[0_12px_32px_-12px_rgb(0_0_0/0.8)]">
      <div className="mb-1 font-semibold text-gh-ink">{title}</div>
      {lines.filter(Boolean).map((line) => (
        <div key={line} className="gh-num text-gh-soft">{line}</div>
      ))}
    </div>
  )
}

// kind: 'bar' (square), 'dot', 'line' or 'band'
export function Legend({ items }) {
  const shape = { bar: 'h-2.5 w-2.5 rounded-[3px]', dot: 'h-2.5 w-2.5 rounded-full', line: 'h-[3px] w-4 rounded-full', band: 'h-2.5 w-4 rounded-[3px] opacity-35' }
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-gh-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={shape[i.kind]} style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

// A quiet rounded button: Cancel, Edit, Show more.
export function GhostButton({ children, className = '', ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`gh-quiet min-h-10 cursor-pointer rounded-full border border-gh-edge px-4 text-[13px] font-semibold whitespace-nowrap text-gh-muted disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  )
}
