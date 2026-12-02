import Card from '../Card'
import { AnimatedNumber } from '../motion'
import { money, percent, UNIT, units } from '../../lib/bets'
import { formatGBP } from '../../utils/format'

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
      className="!border-neon-green/40 bg-gradient-to-br from-neon-green/25 to-neon-green/5 !shadow-[0_16px_40px_-12px_rgba(0,230,118,0.25)]"
      titleClassName="!text-neon-green"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-4">
            <AnimatedNumber value={profit} showSign pence className="text-5xl font-bold tracking-tight text-white" />
            <span className="text-2xl font-semibold text-white">{units(profit)}</span>
          </div>
          <div className="mt-1 text-sm text-white/90">{label} · 1u = {formatGBP(UNIT)}</div>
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
