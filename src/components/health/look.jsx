// Headings and notes for a Panel (../greyhounds/ui.jsx). ./parts has the form and chart pieces the rest of the app
// shares.

export function Title({ children, as: Tag = 'h2' }) {
  return <Tag className="gh-display text-[26px] leading-none font-extrabold">{children}</Tag>
}

// The small uppercase heading over a part of a card: Sleep, Recovery, a lifts session.
export function PartLabel({ children }) {
  return <h3 className="text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">{children}</h3>
}

export function Note({ children, className = 'mb-4' }) {
  return <p className={`mt-1 max-w-[70ch] text-[13px] text-gh-muted ${className}`}>{children}</p>
}
