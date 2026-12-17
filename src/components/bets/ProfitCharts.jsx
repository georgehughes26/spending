import { useState } from 'react'
import { addDays, dayMonth } from '../../lib/health/dates'
import { C, Panel } from '../greyhounds/ui'
import { countBets, plShort, plText } from './look'

// Up to six labels, evenly spread across the weeks.
function spread(n, labelAt) {
  if (n <= 1) return n ? [labelAt(0)] : []
  const k = Math.min(n, 6)
  return Array.from({ length: k }, (_, j) => labelAt(Math.round((j * (n - 1)) / (k - 1))))
}

const weekName = (w) => `${dayMonth(w.week)} to ${dayMonth(addDays(w.week, 6))}`

// A bar a week, up for a profit and down for a loss, from a dashed £0 line. The week under the pointer (or the
// latest) is named above, as on the running-profit chart. With eight weeks or fewer each bar carries its figure.
export function WeeklyProfitCard({ weeks }) {
  const [hover, setHover] = useState(null)
  const n = weeks.length
  const values = weeks.map((w) => w.profit)
  const hi = Math.max(0, ...values)
  const lo = Math.min(0, ...values)
  const span = hi - lo || 1
  const zero = (hi / span) * 100
  const h = hover != null && hover < n ? hover : n - 1
  const at = weeks[h]
  const few = n <= 8

  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (n > 0 && r.width > 0) setHover(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))))
  }

  return (
    <Panel className="p-5 sm:p-6">
      <h2 className="gh-display text-[26px] leading-none font-extrabold">Profit by week</h2>
      <p className="mt-1 text-[13px] text-gh-muted">Weeks start on Monday.</p>

      <div className="gh-num mt-5 h-[22px] truncate text-[13px] text-gh-soft" aria-live="polite">
        {at && `${weekName(at)} · ${at.count ? `${plText(at.profit)} from ${countBets(at.count)}` : 'no bets'}`}
      </div>
      <div className={few ? 'py-5' : 'py-1'}>
        <div
          className="relative h-[160px] touch-pan-y"
          role="img"
          aria-label={`Profit by week. ${weeks.map((w) => `${weekName(w)}: ${plText(w.profit)}`).join('. ')}.`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setHover(null)}
        >
          <span className="absolute inset-x-0 border-t border-dashed border-[#2A3550]" style={{ top: `${zero}%` }} aria-hidden="true" />
          <div className="absolute inset-0 flex gap-[3px] sm:gap-1.5" aria-hidden="true">
            {weeks.map((w, i) => {
              const size = (Math.abs(w.profit) / span) * 100
              const top = w.profit >= 0 ? zero - size : zero
              const on = i === h
              const color = w.profit < 0 ? (on ? '#FF8E96' : C.red) : on ? C.accentSoft : C.accent
              return (
                <div key={w.week} className="relative flex-1">
                  {w.profit !== 0 && (
                    <span
                      className="absolute left-1/2 block w-full max-w-[44px] -translate-x-1/2 rounded-[4px] transition-colors duration-150"
                      style={{ top: `${top}%`, height: `max(2px, ${size}%)`, background: color }}
                    />
                  )}
                  {few && w.profit !== 0 && (
                    <span
                      className="gh-num absolute left-1/2 -translate-x-1/2 text-[11px] font-semibold whitespace-nowrap text-gh-soft"
                      style={w.profit > 0 ? { bottom: `calc(${100 - top}% + 4px)` } : { top: `calc(${top + size}% + 4px)` }}
                    >
                      {plShort(w.profit)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {few ? (
        <div className="mt-1 flex gap-[3px] text-xs text-gh-faint sm:gap-1.5" aria-hidden="true">
          {weeks.map((w) => <span key={w.week} className="flex-1 truncate text-center">{dayMonth(w.week)}</span>)}
        </div>
      ) : (
        <div className="mt-2 flex justify-between text-xs text-gh-faint" aria-hidden="true">
          {spread(n, (i) => dayMonth(weeks[i].week)).map((x, i) => <span key={i}>{x}</span>)}
        </div>
      )}
    </Panel>
  )
}
