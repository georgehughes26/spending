import Card from '../Card'
import { Note } from '../health/parts'
import { gbp, monthLong } from './format'

// Drinking spending against the nights out you mark on the Health page.
export default function NightsOutCard({ months }) {
  return (
    <Card title="Cost of a night out">
      <Note>Your Drinking spending, against the nights out you mark on the Health page.</Note>
      <ul className="divide-y divide-white/10">
        {[...months].reverse().filter((m) => m.nights > 0 || m.current).map((m) => (
          <li key={m.month} className="flex items-baseline justify-between gap-3 py-2 text-sm">
            <span className="text-zinc-300">
              {monthLong(m.month).split(' ')[0]}{m.current ? ' so far' : ''}
              <span className="block text-xs text-zinc-400">{gbp(m.drinking)} on drinks · {m.nights} night{m.nights === 1 ? '' : 's'} out</span>
            </span>
            <span className="shrink-0 font-semibold text-zinc-100">{m.perNight == null ? '—' : `${gbp(m.perNight)} a night`}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
