import { useEffect, useState } from 'react'
import { useHorseBets, useHorseExtras, useHorsePickRuns, useHorseReplay, useHorseSnapshot } from '../hooks/useHorses'
import { RULE, shortDay, ukClock, ukDay } from '../lib/horses'
import BetsTab from '../components/horses/BetsTab'
import ResultsTab from '../components/horses/ResultsTab'
import PricesTab from '../components/horses/PricesTab'
import HowTab from '../components/horses/HowTab'
import { MoneyProvider, Segmented } from '../components/greyhounds/ui'
import '../components/greyhounds/greyhounds.css'

// The Greyhounds page's look and faces (GREYHOUNDS_UI_HANDOVER.md), for the horses (~/horses/HORSES_SPEC.md).
const FONTS =
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;600&display=swap'

function useFonts() {
  useEffect(() => {
    if (document.getElementById('gh-fonts')) return
    const link = document.createElement('link')
    link.id = 'gh-fonts'
    link.rel = 'stylesheet'
    link.href = FONTS
    document.head.appendChild(link)
  }, [])
}

// A display choice remembered on this device only.
function useSaved(key, fallback, parse = (v) => v) {
  const [value, setValue] = useState(() => {
    try {
      const v = localStorage.getItem(key)
      return v == null ? fallback : parse(v)
    } catch {
      return fallback
    }
  })
  const choose = (v) => {
    setValue(v)
    try {
      localStorage.setItem(key, String(v))
    } catch {
      // private browsing: the choice just isn't remembered
    }
  }
  return [value, choose]
}

// Ticks once a minute: moves bets from To run to Result due as their off time passes.
function useNow(everyMs = 60 * 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

const TABS = [
  { value: 'bets', label: 'Bets' },
  { value: 'results', label: 'Results' },
  { value: 'prices', label: 'Prices' },
  { value: 'how', label: 'How it works' },
]

// Where the day is: racing on (until its last off), finished, or no GB jumps racing at all.
function dayState(snapshot, now) {
  if (snapshot?.races === 0) return 'none'
  return snapshot?.lastOff != null && now >= snapshot.lastOff ? 'finished' : 'live'
}

const Clock = ({ children }) => <span className="gh-num">{children}</span>

// The status line. While racing: "Live · prices checked 14:50", the newest snapshot of today's races. After the last
// off: "Racing finished · last prices 14:50", or once tomorrow's 20:00 snapshot is in, "Racing finished · tomorrow's
// prices checked 20:00". No racing: "No GB jumps racing today", with tomorrow's 20:00 snapshot the same way.
function LiveDot({ snapshot, today, now }) {
  const at = (r) => (r?.day === today ? ukClock(r.taken_at) : null)
  const seen = at(snapshot?.last)
  const eve = at(snapshot?.eve)
  const state = dayState(snapshot, now)
  let text
  if (state === 'live') text = seen ? <>Live · prices checked <Clock>{seen}</Clock></> : 'Live · bet365 prices from 8am'
  else {
    const head = state === 'none' ? 'No GB jumps racing today' : 'Racing finished'
    text = eve ? <>{head} · tomorrow’s prices checked <Clock>{eve}</Clock></> : seen ? <>{head} · last prices <Clock>{seen}</Clock></> : head
  }
  return (
    <div className="flex items-center gap-2 text-[13px] text-[#9BA1AE]">
      <span
        className={`h-2 w-2 rounded-full ${state === 'live' ? 'bg-[#3DDC97] shadow-[0_0_0_4px_rgb(61_220_151/0.15)]' : 'bg-[#6E7584]'}`}
        aria-hidden="true"
      />
      <span>{text}</span>
    </div>
  )
}

// The note when the newest snapshot failed: today's prices while racing is on, or tomorrow's 20:00 one.
function failedNote(snapshot, now) {
  if (snapshot?.failed === 'eve') return 'Tomorrow’s 20:00 bet365 prices didn’t come through.'
  if (snapshot?.failed === 'day' && dayState(snapshot, now) === 'live') return 'The last bet365 price check didn’t work. It tries again at the next half hour.'
  return null
}

// Everything the page shows, from data it's given: the page below loads it, and it can be shown with any data.
export function HorsesView({ bets, betsError, extras, extrasError, runs, runsError, replay, snapshot, today, now, tab, onTab, money, onMoney, onSize }) {
  const start = bets?.length ? bets.reduce((d, b) => (b.day < d ? b.day : d), bets[0].day) : null
  const modelThrough = runs?.find((r) => r.model_through)?.model_through ?? null

  return (
    <MoneyProvider value={money}>
      <div className="gh min-h-svh">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-[1_1_320px]">
              <h2 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Horses</h2>
              <p className="mt-1.5 text-[#9BA1AE]">
                {modelThrough ? `Models to ${shortDay(modelThrough)} · ` : ''}
                GB jumps each-way at bet365 · value over {RULE.two.toFixed(2)} is 2u, else 1u ·{' '}
                {start ? `paper bets from ${shortDay(start)}` : 'paper bets from the first pick'}
              </p>
              {failedNote(snapshot, now) && <p className="mt-1.5 text-[13px] text-[#F5B841]">{failedNote(snapshot, now)}</p>}
            </div>
            <div className="flex w-full flex-col items-start gap-3 sm:w-auto sm:items-end">
              <LiveDot snapshot={snapshot} today={today} now={now} />
              <Segmented tabs label="Views" items={TABS} value={tab} onChange={onTab} />
            </div>
          </div>

          <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab)?.label}>
            {tab === 'bets' && (
              <BetsTab bets={bets} error={betsError} extras={extras} runs={runs} today={today} now={now} start={start} onMoney={onMoney} onSize={onSize} />
            )}
            {tab === 'results' && <ResultsTab bets={bets} error={betsError} start={start} />}
            {tab === 'prices' && <PricesTab bets={bets} error={betsError} extras={extras} extrasError={extrasError} replay={replay} today={today} />}
            {tab === 'how' && <HowTab runs={runs} runsError={runsError} modelThrough={modelThrough} />}
          </div>
        </div>
      </div>
    </MoneyProvider>
  )
}

export default function HorsesPage() {
  useFonts()
  const now = useNow()
  const today = ukDay(now)
  const [tab, setTab] = useSaved('horses_tab', 'bets', (v) => (TABS.some((t) => t.value === v) ? v : 'bets'))
  const [moneyOn, setMoneyOn] = useSaved('horses_money', false, (v) => v === 'true')
  const [size, setSize] = useSaved('horses_unit_gbp', 10, (v) => (Number(v) > 0 ? Number(v) : 10))
  // the header needs the bets' first day on every tab
  const { bets, error: betsError } = useHorseBets(true)
  const { extras, error: extrasError } = useHorseExtras(bets, tab === 'bets' || tab === 'prices')
  const { runs, error: runsError } = useHorsePickRuns(true)
  const replay = useHorseReplay(tab === 'prices')
  const snapshot = useHorseSnapshot()

  return (
    <HorsesView
      bets={bets}
      betsError={betsError}
      extras={extras}
      extrasError={extrasError}
      runs={runs}
      runsError={runsError}
      replay={replay}
      snapshot={snapshot}
      today={today}
      now={now}
      tab={tab}
      onTab={setTab}
      money={{ on: moneyOn, size }}
      onMoney={setMoneyOn}
      onSize={setSize}
    />
  )
}
