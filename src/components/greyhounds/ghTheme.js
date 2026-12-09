import { GREEN, RED, YELLOW } from '../../utils/colors'
import { chartTheme } from '../health/chartTheme'

// The three pickers. Their lines also differ in pattern (solid, dashed,
// dotted), so they can be told apart without colour.
export const ghTheme = { ...chartTheme, model: GREEN, fav: '#d4d4d8', rp: YELLOW, won: GREEN, lost: RED, steady: '#71717a' }
export const DASH = { model: undefined, fav: '7 4', rp: '2 4' }

// Badges for a result. Every one also has a word.
export const TINT = {
  won: 'border-neon-green/40 bg-neon-green/15 text-neon-green',
  lost: 'border-neon-red/50 bg-neon-red/15 text-neon-red',
  none: 'border-white/15 bg-white/10 text-zinc-200',
}

// The racing jackets for traps 1 to 6, with the trap number always on them.
export const TRAP = {
  1: 'bg-[#d7263d] text-white',
  2: 'bg-[#1f5fbf] text-white',
  3: 'bg-white text-zinc-950',
  4: 'bg-black text-white ring-1 ring-inset ring-white/45',
  5: 'bg-[#f28c28] text-zinc-950',
  // black and white stripes; the red number sits on a white patch so it can be read
  6: 'bg-[repeating-linear-gradient(180deg,#fff_0_3px,#111_3px_6px)] text-[#d7263d]',
}
