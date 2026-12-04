// One labelled number in a green summary card.
export function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-white/80">{label}</div>
      <div className="text-lg font-semibold text-white">{value}</div>
      {note && <div className="text-xs text-white/80">{note}</div>}
    </div>
  )
}
