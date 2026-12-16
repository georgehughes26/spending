export default function NumberField({ label, value, onChange, id }) {
  return (
    <label htmlFor={id} className="block min-w-0">
      <span className="mb-1.5 block text-[13px] text-gh-muted">{label}</span>
      <div className="flex min-h-11 items-center rounded-lg border border-gh-edge bg-gh-field transition-colors duration-150 focus-within:border-gh-accent">
        <span className="gh-num pl-3 text-gh-muted">£</span>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={value}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          className="gh-num w-full rounded-lg bg-transparent px-2 py-2 text-sm text-gh-ink outline-none"
        />
      </div>
    </label>
  )
}
