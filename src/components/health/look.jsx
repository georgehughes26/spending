// The Health page in the Greyhounds page's look (../greyhounds/ui.jsx, greyhounds.css), as the Bet Tracker is.
// The dashboard still uses ./parts and ./chartTheme, so those keep the rest of the app's look.

export function Title({ children, as: Tag = 'h2' }) {
  return <Tag className="gh-display text-xl font-semibold">{children}</Tag>
}

// The small uppercase heading over a part of a card: Sleep, Recovery, a lifts session.
export function PartLabel({ children }) {
  return <h3 className="text-xs font-semibold tracking-[0.08em] text-[#9BA1AE] uppercase">{children}</h3>
}

export function Note({ children, className = 'mb-4' }) {
  return <p className={`mt-1 max-w-[70ch] text-[13px] text-[#9BA1AE] ${className}`}>{children}</p>
}

export function Strong({ children }) {
  return <span className="gh-num font-semibold text-[#E8EAF0]">{children}</span>
}

export function TooltipBox({ title, lines }) {
  return (
    <div className="rounded-[10px] border border-[#262A34] bg-[#0D0F13] px-3 py-2 text-xs shadow-[0_12px_32px_-12px_rgb(0_0_0/0.8)]">
      <div className="mb-1 font-semibold text-[#E8EAF0]">{title}</div>
      {lines.filter(Boolean).map((line) => (
        <div key={line} className="gh-num text-[#C9CEDA]">{line}</div>
      ))}
    </div>
  )
}

// kind: 'bar' (square), 'dot', 'line' or 'band'
export function Legend({ items }) {
  const shape = { bar: 'h-2.5 w-2.5 rounded-[3px]', dot: 'h-2.5 w-2.5 rounded-full', line: 'h-[3px] w-4 rounded-full', band: 'h-2.5 w-4 rounded-[3px] opacity-35' }
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#9BA1AE]">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={shape[i.kind]} style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  )
}
