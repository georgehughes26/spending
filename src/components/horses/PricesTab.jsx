import { useMemo, useState } from 'react'
import { PICK_TIMES, bestTime, byOff, count, dayName, labelName, labelShort, odds, offTime, pairKey, pickLabel, priceLine } from '../../lib/horses'
import { C, Panel, plColor, useMoney } from '../greyhounds/ui'
import { EwPill, Sparkline } from './ui'

const PAGE = 20
const PICK_LABELS = new Set(PICK_TIMES.map((t) => t.value))
// shorter row names for a phone
const PHONE_NAME = { 'T-10': '10 min before', SP: 'SP' }

// "What's the best time to bet?": every settled pick re-priced at each snapshot, against the price actually taken.
function BestTimeCard({ bets, extras }) {
  const { pl } = useMoney()
  const data = useMemo(() => bestTime(bets, extras), [bets, extras])
  const biggest = Math.max(...data.rows.map((r) => Math.abs(r.diff)), 0.01)
  const grid =
    'grid grid-cols-[minmax(0,1fr)_2.5rem_5rem_5.5rem] items-center gap-2 text-xs md:grid-cols-[minmax(0,1fr)_5rem_7rem_minmax(0,2fr)_7rem] md:gap-4 md:text-[13px]'
  return (
    <Panel className="py-2">
      <div className="px-4 py-3.5 md:px-6">
        <h2 className="gh-display text-xl font-semibold">The best time to bet</h2>
        <p className="mt-1 max-w-[72ch] text-[13px] text-[#9BA1AE]">
          What the settled picks would have made had each been taken at that snapshot’s bet365 price, still with Best Odds Guaranteed.
          “Against the price taken” compares the same bets, so a time with fewer of them still compares fairly. Above zero, that time beat
          the pick time.
        </p>
      </div>
      {data.rows.length === 0 ? (
        <p className="border-t border-[#1A1D24] px-4 py-5 text-sm text-[#9BA1AE] md:px-6">
          This builds up as the picks settle, about half an hour after their races.
        </p>
      ) : (
        <div role="table" aria-label="Each snapshot's price against the price taken">
          <div role="row" className={`${grid} border-t border-[#1A1D24] px-4 py-2 text-xs font-semibold text-[#6E7584] md:px-6`}>
            <span role="columnheader">Price at</span>
            <span role="columnheader" className="text-right">Bets</span>
            <span role="columnheader" className="text-right">If taken then</span>
            <span role="columnheader" className="hidden md:block"><span className="sr-only">Difference, as a bar</span></span>
            <span role="columnheader" className="text-right">Against taken</span>
          </div>
          {data.rows.map((r) => {
            const mine = PICK_LABELS.has(r.label)
            return (
              <div role="row" key={r.label} className={`${grid} gh-row border-t border-[#1A1D24] px-4 py-[11px] md:px-6`}>
                <span role="rowheader" className="flex min-w-0 items-center gap-2 font-semibold">
                  <span className="truncate md:hidden">{PHONE_NAME[r.label] ?? labelName(r.label)}</span>
                  <span className="truncate max-md:hidden">{r.label === 'SP' ? 'Bookmaker SP' : labelName(r.label)}</span>
                  {mine && (
                    <span className="shrink-0 rounded-full bg-[rgb(142_162_255/0.12)] px-2 py-0.5 text-[11px] font-semibold text-[#B4C1FF]">
                      pick<span className="max-md:hidden"> time</span>
                    </span>
                  )}
                </span>
                <span role="cell" className="gh-num text-right text-[#C9CEDA]">{count(r.n)}</span>
                <span role="cell" className="gh-num text-right font-semibold" style={{ color: plColor(r.pl) }}>{pl(r.pl)}</span>
                <span role="cell" className="hidden items-center md:flex" aria-hidden="true">
                  <span className="relative h-2 w-full">
                    <span className="absolute top-0 left-1/2 h-2 w-px bg-[#2A2E38]" />
                    <span
                      className="absolute top-0 h-2 rounded-[4px]"
                      style={{
                        width: `${(Math.abs(r.diff) / biggest) * 50}%`,
                        left: r.diff >= 0 ? '50%' : `${50 - (Math.abs(r.diff) / biggest) * 50}%`,
                        background: r.diff >= 0 ? C.accent : C.red,
                      }}
                    />
                  </span>
                </span>
                <span role="cell" className="gh-num text-right font-semibold" style={{ color: r.diff === 0 ? C.muted : plColor(r.diff) }}>
                  {pl(r.diff)}
                </span>
              </div>
            )
          })}
          <p className="border-t border-[#1A1D24] px-4 py-3 text-xs text-[#9BA1AE] md:px-6">
            {count(data.counted)} settled bet{data.counted === 1 ? '' : 's'}
            {data.left ? `; ${count(data.left)} dead heat${data.left === 1 ? '' : 's'} left out` : ''}. A race that had gone off has no later prices.
          </p>
        </div>
      )}
    </Panel>
  )
}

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
              <span className="flex items-baseline gap-2">
                <span className="gh-num shrink-0 font-semibold">{offTime(first)}</span>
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

// The Prices tab: for the picks, how bet365's price moved from the morning to the off, and which time paid best.
export default function PricesTab({ bets, error, extras, extrasError, today }) {
  if (error) return <p className="text-sm text-[#FF7A7A]">Couldn't load the bets: {error}.</p>
  if (!bets) return <p className="text-sm text-[#9BA1AE]">Loading the prices…</p>
  return (
    <div className="flex flex-col gap-5">
      {extrasError && <p className="text-sm text-[#FF7A7A]">Couldn't load the prices: {extrasError}.</p>}
      <BestTimeCard bets={bets} extras={extras} />
      <PickPricesCard bets={bets} extras={extras} today={today} />
    </div>
  )
}
