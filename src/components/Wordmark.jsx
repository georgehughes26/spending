// The app's name, as the sidebar, the phone header and the sign-in page show it.
export default function Wordmark({ as: Tag = 'h1', className = '' }) {
  return (
    <Tag className={`gh-display flex items-center gap-2 font-semibold tracking-[-0.02em] text-gh-ink ${className}`}>
      <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px] bg-gh-accent" />
      George
    </Tag>
  )
}
