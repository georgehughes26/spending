import { useEffect, useId } from 'react'
import { motion } from 'framer-motion'

// Buttons and the form sheet for the Bet Tracker, in the Greyhounds page's look. The rest comes from ../greyhounds/ui.

// The page's one main action: Add bet, Save.
export function MainButton({ children, className = '', ...rest }) {
  return (
    <button
      type="button"
      {...rest}
      className={`min-h-10 cursor-pointer rounded-[10px] bg-gh-accent px-4 text-sm font-bold whitespace-nowrap text-gh-on-accent transition-colors duration-150 hover:bg-gh-accent-soft disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-gh-accent ${className}`}
    >
      {children}
    </button>
  )
}

// A smaller rounded action. accent: the periwinkle ring (Settle); quiet: a grey outline (Cancel, Show more).
export function SmallButton({ tone = 'quiet', children, className = '', ...rest }) {
  const look =
    tone === 'accent'
      ? 'border-gh-accent bg-gh-accent/12 text-gh-ink hover:bg-gh-accent/22'
      : 'gh-quiet border-gh-edge text-gh-muted'
  return (
    <button
      type="button"
      {...rest}
      className={`min-h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`}
    >
      {children}
    </button>
  )
}

// A sheet from the bottom on a phone, a centred box on a wider screen. Escape or a tap outside closes it.
export function Modal({ title, onClose, children }) {
  const id = useId()
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <motion.div
      className="fixed inset-0 z-40 flex items-end justify-center bg-[rgb(4_7_15/0.74)] sm:items-center sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="max-h-[88svh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-gh-line bg-gh-panel p-5 shadow-[0_24px_60px_-16px_rgb(0_0_0/0.8)] sm:rounded-2xl sm:p-6"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={id} className="gh-display mb-5 text-[26px] leading-none font-extrabold">{title}</h2>
        {children}
      </motion.div>
    </motion.div>
  )
}
