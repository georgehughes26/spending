// The Bet Tracker in the Greyhounds page's look (../greyhounds/ui.jsx, greyhounds.css): what it needs that the dogs
// don't. Money is always £ here, written as the dogs' P/L is in £ ('+£12.00', '−£3.50'), and never as a percentage.

const twoDp = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 })
const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '')
const cents = (v) => Math.round((Number(v) || 0) * 100) / 100

// gbp(12.5) -> '£12.50'
export const gbp = (v) => `${cents(v) < 0 ? '−' : ''}£${twoDp.format(Math.abs(cents(v)))}`
// plText(4) -> '+£4.00', plText(-3) -> '−£3.00', plText(0) -> '£0.00', plText(null) -> '—'
export const plText = (v) => (v == null ? '—' : `${sign(cents(v))}£${twoDp.format(Math.abs(cents(v)))}`)
// To the pound, for the calendar's small squares and the week bars: '+£12', '−£4'.
export const plShort = (v) => `${sign(Math.round(v))}£${whole.format(Math.abs(Math.round(v)))}`

// Green for a profit, red for a loss, and plain for level or nothing yet.
export const plTone = (v) => (v == null || cents(v) === 0 ? '#C9CEDA' : v > 0 ? '#3DDC97' : '#FF7A7A')

export const countBets = (n) => `${n} bet${n === 1 ? '' : 's'}`

// The page's money for the shared pieces that read it (the running-profit chart): £, a pound a unit.
export const IN_POUNDS = { on: true, size: 1 }

// The result as one of the dogs' pills: a word, never colour alone.
export const RESULT_PILL = {
  won: { tone: 'won', text: 'Won' },
  lost: { tone: 'lost', text: 'Lost' },
  each_way: { tone: 'placed', text: 'EW' },
}

// The softer squares the form guide and calendar use, in the pills' colours.
export const TINT = {
  won: 'bg-[rgb(61_220_151/0.12)] text-[#3DDC97]',
  each_way: 'bg-[rgb(142_162_255/0.14)] text-[#B4C1FF]',
  lost: 'bg-[rgb(255_122_122/0.10)] text-[#FF7A7A]',
}

export const FIELD =
  'min-h-11 w-full min-w-0 rounded-lg border border-[#262A34] bg-[#0A0B0E] px-3 text-sm text-[#E8EAF0] outline-none transition-colors duration-150 [color-scheme:dark] focus:border-[#8EA2FF]'
