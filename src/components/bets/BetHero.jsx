import Card from '../Card'
import { AnimatedNumber } from '../motion'
import { money, percent } from '../../lib/bets'

function Figure({ label, value, note }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-white/80">{label}</div>
      <div className="text-lg font-semibold text-white">{value}</div>
      {note && <div className="text-xs text-white/80">{note}</div>}
    </div>
  )
}

export default function BetHero({ summary, label }) {
  const { profit, staked, returned, roi, winRate, won, bets } = summary
  return (
    <Card
      title="Profit and loss"
      className="!border-0 bg-gradient-to-br from-pink-600 to-rose-600 dark:from-emerald-600 dark:to-teal-700 !shadow-[0_16px_40px_-12px_rgba(219,39,119,0.45)] dark:!shadow-[0_16px_40px_-12px_rgba(16,185,129,0.35)]"
      titleClassName="!text-pink-100 dark:!text-emerald-50"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <AnimatedNumber value={profit} showSign pence className="block text-5xl font-bold tracking-tight text-white" />
          <div className="mt-1 text-sm text-white/90">{label}</div>
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <Figure label="Staked" value={money(staked)} note={`${bets} bet${bets === 1 ? '' : 's'}`} />
          <Figure label="Returned" value={money(returned)} note="Stakes included" />
          <Figure label="ROI" value={percent(roi, true)} note={roi == null ? null : 'Profit per £100 staked'} />
          <Figure label="Win rate" value={percent(winRate)} note={bets ? `${won} of ${bets} won` : null} />
        </div>
      </div>
    </Card>
  )
}
