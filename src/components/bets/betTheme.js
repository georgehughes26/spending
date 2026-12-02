import { GREEN, RED, YELLOW } from '../../utils/colors'
import { chartTheme } from '../health/chartTheme'

// Every mark in these colours also has a word, letter or sign with it, so red
// and green never have to be told apart by colour alone.
export const betTheme = { ...chartTheme, won: GREEN, partial: YELLOW, lost: RED }

// Softer versions for badges and calendar days.
export const TINT = {
  won: 'border-neon-green/40 bg-neon-green/15 text-neon-green',
  each_way: 'border-neon-yellow/40 bg-neon-yellow/15 text-neon-yellow',
  lost: 'border-neon-red/50 bg-neon-red/15 text-neon-red',
  none: 'border-white/15 bg-white/10 text-zinc-200',
}
