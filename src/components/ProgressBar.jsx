// A thin bar, as the Greyhounds page's chance bars: periwinkle unless barClassName says otherwise.
export default function ProgressBar({ value, className = '', barClassName = '' }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-[3px] bg-gh-line ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-[3px] bg-gh-accent transition-[width] duration-300 ${barClassName}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}
