import { useMemo, useState } from 'react'
import { byOff, count, dayName, labelShort, odds, offTime, pairKey, pickLabel, priceLine } from '../../lib/horses'
import { Panel } from '../greyhounds/ui'
import ReplayCards from './ReplayCards'
import { Cloth, EwPill, Sparkline } from './ui'

const PAGE = 20

// '5/1 to 3/1, shortened' from the first and last snapshot prices.
function moveText(line) {
  if (line.length < 2) return null
  const a = line[0]
  const b = line.at(-1)
  const word = Number(b.b365_win) < Number(a.b365_win) ? 'shortened' : Number(b.b365_win) > Number(a.b365_win) ? 'drifted' : 'no change'
  return { from: odds(a.b365_win, a.b365_frac), to: odds(b.b365_win, b.b365_frac), word }
}

// Each picked horse's bet365 price from its first snapshot to 10 minutes before the off, newest first.
function PickPricesCard({ bets, extras, today }) {
  const [shown, setShown] = useState(PAGE)
  const picks = useMemo(() => {
    const byPair = new Map()
    for (const b of [...bets].sort(byOff)) byPair.set(pairKey(b), [...(byPair.get(pairKey(b)) ?? []), b])
    return [...byPair.values()].reverse()
  }, [bets])

  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-xl font-semibold">Each pick’s price through the day</h2>
        <p className="mt-1 max-w-[72ch] text-[13px] text-[#9BA1AE]">
          bet365’s win price at every snapshot, from the night before (when bet365 has priced the race) and 08:01 to 10 minutes before the off.
          The dots are the prices taken.
        </p>
      </div>
      {picks.length === 0 && <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#9BA1AE] md:px-6">No picks yet.</p>}
      {picks.slice(0, shown).map((group) => {
        const first = group[0]
        const extra = extras.get(pairKey(first))
        const line = priceLine(extra?.prices)
        const taken = new Set(group.map((b) => b.price_label))
        const move = moveText(line)
        const sp = extra?.result?.sp_frac || (first.sp != null ? odds(first.sp) : null)
        return (
          <div
            key={pairKey(first)}
            className="gh-row flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#1A1D24] px-4 py-3 md:flex-nowrap md:px-6"
          >
            <span className="w-full min-w-0 md:order-1 md:w-auto md:flex-1">
              <span className="flex items-center gap-2">
                <span className="gh-num shrink-0 font-semibold">{offTime(first)}</span>
                <Cloth cloth={extra?.runner?.cloth} silk={extra?.runner?.silk} compact />
                <span className="truncate font-semibold">{first.horse}</span>
                <span className="gh-num ml-auto shrink-0 text-[13px] md:hidden">
                  <span className="font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#6E7584]">SP </span>
                  {sp ?? '—'}
                </span>
              </span>
              <span className="mt-0.5 block truncate text-xs text-[#9BA1AE]">
                {first.day === today ? 'Today' : dayName(first.day)} · {first.course}
              </span>
            </span>
            {/* phones: the pick times and the move share a line; wider, each is its own column */}
            <span className="flex w-full items-center justify-between gap-3 md:contents">
            <span className="flex shrink-0 flex-wrap gap-1.5 md:order-2 md:w-[188px]">
              {group.map((b) => (
                <span key={b.pick_time} className="flex items-center gap-1.5 text-xs text-[#9BA1AE]">
                  <span className="gh-num">{pickLabel(b.pick_time)}</span>
                  <EwPill stake={b.stake} />
                </span>
              ))}
            </span>
            <span className="gh-num shrink-0 text-right text-[13px] md:order-4 md:w-[150px]">
              {move ? (
                <>
                  {move.from} <span className="text-[#6E7584]">to</span> {move.to}
                  <span className="block font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#9BA1AE]">{move.word}</span>
                </>
              ) : (
                <span className="text-[#6E7584]">—</span>
              )}
            </span>
            </span>
            <span className="w-full md:order-3 md:w-[220px]">
              {line.length > 1 ? (
                <Sparkline
                  width={220}
                  height={36}
                  points={line.map((r) => ({ v: Number(r.b365_win), mark: taken.has(r.label) }))}
                  label={`bet365 price through the day: ${line.map((r) => `${labelShort(r.label)} ${odds(r.b365_win, r.b365_frac)}`).join(', ')}`}
                />
              ) : (
                <span className="text-xs text-[#6E7584]">{line.length ? 'One snapshot so far' : 'No snapshots read'}</span>
              )}
            </span>
            <span className="gh-num hidden shrink-0 text-right text-[13px] md:order-5 md:block md:w-[64px]" title="Bookmaker SP">
              <span className="font-[Inter,ui-sans-serif,sans-serif] text-xs text-[#6E7584]">SP </span>
              {sp ?? '—'}
            </span>
          </div>
        )
      })}
      {picks.length > shown && (
        <div className="border-t border-[#1A1D24] px-4 py-3.5 md:px-6">
          <button
            type="button"
            onClick={() => setShown(shown + PAGE)}
            className="min-h-9 cursor-pointer rounded-lg border border-[#262A34] px-3.5 text-[13px] font-semibold text-[#E8EAF0] hover:bg-[#171A21]"
          >
            Show more ({count(picks.length - shown)} left)
          </button>
        </div>
      )}
    </Panel>
  )
}

// The Prices tab: which pick time pays best (the replay of every snapshot), and how bet365's price moved for the picks.
export default function PricesTab({ bets, error, extras, extrasError, replay, today }) {
  if (error) return <p className="text-sm text-[#FF7A7A]">Couldn't load the bets: {error}.</p>
  if (!bets) return <p className="text-sm text-[#9BA1AE]">Loading the prices…</p>
  return (
    <div className="flex flex-col gap-5">
      {extrasError && <p className="text-sm text-[#FF7A7A]">Couldn't load the prices: {extrasError}.</p>}
      <ReplayCards replay={replay} />
      <PickPricesCard bets={bets} extras={extras} today={today} />
    </div>
  )
}
