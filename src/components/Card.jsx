// A card in the app's look: the dark panel with its title in the display face, as on the Greyhounds page.
// `action` is an optional control (e.g. a + button) shown on the right of the title row.
export default function Card({ title, action, className = '', titleClassName = '', children }) {
  const titleClass = `gh-display text-[26px] leading-none font-extrabold ${titleClassName}`
  return (
    <section className={`min-w-0 rounded-2xl border border-gh-line bg-gh-panel p-5 sm:p-6 ${className}`}>
      {title && !action && <h2 className={`mb-4 ${titleClass}`}>{title}</h2>}
      {title && action && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className={titleClass}>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
