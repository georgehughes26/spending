// One labelled number in a summary panel's list (a <dl>): the number in the condensed figure face.
export function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-gh-muted">{label}</dt>
      <dd className="gh-figure mt-1 text-[28px] leading-none text-gh-ink sm:text-[32px]">{value}</dd>
      {note && <dd className="mt-1 text-xs text-gh-faint">{note}</dd>}
    </div>
  )
}
