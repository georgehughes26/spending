import { motion } from 'framer-motion'

// Just a press acknowledgment on click -- no hover scaling, that read as
// overkill on a dense data app where most "hover" is actually a mouse just
// passing over on its way somewhere else.
export const tapScale = { whileTap: { scale: 0.98 } }

const pageVariants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
}

// Every route's content sits inside this so page changes read as one
// deliberate transition instead of an instant swap.
export function PageTransition({ children }) {
  return (
    <motion.div
      initial="initial"
      animate="animate"
      exit="exit"
      variants={pageVariants}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  )
}
