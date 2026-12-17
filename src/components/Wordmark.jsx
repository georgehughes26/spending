// The app's name, as the sidebar, the phone header and the sign-in page show it: condensed capitals after a small
// badge of the four kit colours (Money, Reselling, Health, Betting).
export default function Wordmark({ as: Tag = 'h1', className = '' }) {
  return (
    <Tag className={`gh-display flex items-center gap-2.5 leading-none font-black text-gh-ink ${className}`}>
      <span aria-hidden="true" className="grid h-3 w-3 shrink-0 grid-cols-2 gap-px overflow-hidden rounded-[3px]">
        <i className="bg-area-money" />
        <i className="bg-area-resale" />
        <i className="bg-area-health" />
        <i className="bg-area-betting" />
      </span>
      George
    </Tag>
  )
}
