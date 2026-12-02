import { motion } from 'framer-motion'
import { tapScale } from '../motion'

export const inputClass =
  'min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-pink-600 dark:focus:border-emerald-400'

export function Note({ children }) {
  return <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">{children}</p>
}

export function Strong({ children }) {
  return <span className="font-semibold text-zinc-900 dark:text-zinc-100">{children}</span>
}

export function TooltipBox({ title, lines }) {
  return (
    <div className="rounded-lg border border-pink-200 dark:border-[var(--border-dark)] bg-white dark:bg-[var(--surface-dark)] px-3 py-2 text-xs shadow-sm">
      <div className="mb-1 font-medium text-zinc-900 dark:text-zinc-100">{title}</div>
      {lines.filter(Boolean).map((line) => (
        <div key={line} className="text-zinc-600 dark:text-zinc-300">{line}</div>
      ))}
    </div>
  )
}

// kind: 'bar' (square), 'dot', 'line' or 'band'
export function Legend({ items }) {
  const shape = { bar: 'h-2.5 w-2.5 rounded-[3px]', dot: 'h-2.5 w-2.5 rounded-full', line: 'h-0.5 w-4', band: 'h-2.5 w-4 rounded-[3px] opacity-30' }
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={shape[i.kind]} style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  )
}

export function Modal({ title, onClose, children }) {
  return (
    <motion.div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[85svh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 dark:bg-[var(--surface-dark)] sm:rounded-2xl"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-100">{title}</h3>
        {children}
      </motion.div>
    </motion.div>
  )
}

export function GhostButton({ children, ...props }) {
  return (
    <motion.button
      {...tapScale}
      type="button"
      {...props}
      className="min-h-11 cursor-pointer rounded-lg border border-zinc-300 dark:border-white/15 px-4 text-sm font-medium text-zinc-700 dark:text-zinc-300 transition-colors duration-150 hover:bg-zinc-100 dark:hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </motion.button>
  )
}

export function MainButton({ children, ...props }) {
  return (
    <motion.button
      {...tapScale}
      type="button"
      {...props}
      className="min-h-11 cursor-pointer rounded-lg bg-pink-600 dark:bg-emerald-400 px-5 text-sm font-medium text-white dark:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </motion.button>
  )
}
