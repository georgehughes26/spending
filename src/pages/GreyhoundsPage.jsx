import { useEffect, useState } from 'react'
import { useGreyhoundBets, useGreyhoundModel, useGreyhoundPickDays, useGreyhoundRaces } from '../hooks/useGreyhounds'
import { BET_RULE, LIVE_START, shortDay, ukDay } from '../lib/greyhounds'
import BetsTab from '../components/greyhounds/BetsTab'
import RacesTab from '../components/greyhounds/RacesTab'
import HowTab from '../components/greyhounds/HowTab'
import { MoneyProvider, Segmented } from '../components/greyhounds/ui'
import '../components/greyhounds/greyhounds.css'

// The page's own faces (GREYHOUNDS_UI_HANDOVER.md), loaded when it first opens. The rest of the app keeps its own.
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

const TABS = [
  { value: 'bets', label: 'Bets' },
  { value: 'races', label: 'All races' },
  { value: 'how', label: 'How it works' },
]

// Ticks once a minute: moves bets from To run to Result due as their start time passes.
function useNow(everyMs = 60 * 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

// "Live · prices checked 13:31": the latest bet365 price seen for today's bets.
function LiveDot({ bets, today }) {
  const seen = (bets ?? []).filter((b) => b.day === today && b.b365_at).map((b) => b.b365_at).sort().at(-1)
  return (
    <div className="flex items-center gap-2 text-[13px] text-[#9BA1AE]">
      <span className="h-2 w-2 rounded-full bg-[#3DDC97] shadow-[0_0_0_4px_rgb(61_220_151/0.15)]" aria-hidden="true" />
      <span>{seen ? <>Live · prices checked <span className="gh-num">{seen}</span></> : 'Live · bet365 prices from 9am'}</span>
    </div>
  )
}

const modelName = (model) => (model?.label || '').match(/^v[\d.]+/)?.[0] ?? model?.label ?? ''

// Everything the page shows, from data it's given: the page below loads it, and it can be shown with any data.
export function GreyhoundsView({ model, modelError, bets, betsError, races, racesError, pickDays, pickDaysError, today, now, tab, onTab, money, onMoney, onSize }) {
  const liveStart = model?.live_start ?? LIVE_START
  const one = model?.bet_rule?.one_unit ?? BET_RULE.one
  const two = model?.bet_rule?.two_units ?? BET_RULE.two
  const failed = model?.job?.failed ?? []
  const name = modelName(model)

  return (
    <MoneyProvider value={money}>
      <div className="gh min-h-svh">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-0 flex-[1_1_320px]">
              <h2 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Greyhounds</h2>
              <p className="mt-1.5 text-[#9BA1AE]">
                {name ? `Model ${name} · ` : ''}
                {one}+ chance is 1 unit, {two}+ is 2 units · paper bets from {shortDay(liveStart)}
              </p>
              {failed.length > 0 && (
                <p className="mt-1.5 text-[13px] text-[#F5B841]">
                  The last update had a problem with: {failed.join(', ')}. It’ll try again on the next run.
                </p>
              )}
              {modelError && <p className="mt-1.5 text-[13px] text-[#FF7A7A]">Couldn't load the model's details: {modelError}.</p>}
            </div>
            <div className="flex w-full flex-col items-start gap-3 sm:w-auto sm:items-end">
              <LiveDot bets={bets} today={today} />
              <Segmented tabs label="Views" items={TABS} value={tab} onChange={onTab} />
            </div>
          </div>

          <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab)?.label}>
            {tab === 'bets' && (
              <BetsTab
                bets={bets}
                error={betsError}
                today={today}
                now={now}
                liveStart={liveStart}
                test={model?.bet_test}
                onMoney={onMoney}
                onSize={onSize}
              />
            )}
            {tab === 'races' && (
              <RacesTab races={races} error={racesError} bets={bets} pickDays={pickDays} pickDaysError={pickDaysError} today={today} now={now} />
            )}
            {tab === 'how' && <HowTab model={model} />}
          </div>
        </div>
      </div>
    </MoneyProvider>
  )
}

export default function GreyhoundsPage() {
  useFonts()
  const now = useNow()
  const today = ukDay(now)
  const [tab, setTab] = useSaved('greyhounds_tab', 'bets', (v) => (TABS.some((t) => t.value === v) ? v : 'bets'))
  const [moneyOn, setMoneyOn] = useSaved('greyhounds_money', false, (v) => v === 'true')
  const [size, setSize] = useSaved('greyhounds_unit_gbp', 10, (v) => (Number(v) > 0 ? Number(v) : 10))
  const { model, error: modelError } = useGreyhoundModel()
  // the bets show on the Bets tab and mark our races on the All races tab; loaded on every tab, as the status line
  // ("prices checked 13:31") comes from them and must read the same whichever tab is open
  const { bets, error: betsError } = useGreyhoundBets(true)
  const { races, error: racesError } = useGreyhoundRaces('live', tab === 'races' ? today : null)
  const { days: pickDays, error: pickDaysError } = useGreyhoundPickDays(tab === 'races')

  return (
    <GreyhoundsView
      model={model}
      modelError={modelError}
      bets={bets}
      betsError={betsError}
      races={races}
      racesError={racesError}
      pickDays={pickDays}
      pickDaysError={pickDaysError}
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
