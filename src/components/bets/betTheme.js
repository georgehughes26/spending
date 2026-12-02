import { chartTheme } from '../health/chartTheme'

// Every mark in these colours also has a word, letter or sign with it, so red
// and green never have to be told apart by colour alone.
export const betTheme = { ...chartTheme, won: '#10b981', partial: '#facc15', lost: '#ef4444' }

// Softer versions for badges and calendar days.
export const TINT = {
  won: 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200',
  each_way: 'border-yellow-400/50 bg-yellow-400/20 text-yellow-300',
  lost: 'border-red-500/50 bg-red-500/25 text-red-200',
  none: 'border-white/15 bg-white/10 text-zinc-200',
}
