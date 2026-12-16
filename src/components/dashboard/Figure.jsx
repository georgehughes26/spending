// One labelled number in a summary panel's list (a <dl>).
export function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gh-muted">{label}</dt>
      <dd className="gh-num mt-1 text-lg font-semibold text-gh-ink sm:text-xl">{value}</dd>
      {note && <dd className="mt-0.5 text-xs text-gh-faint">{note}</dd>}
    </div>
  )
}
