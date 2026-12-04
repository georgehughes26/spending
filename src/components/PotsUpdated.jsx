import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { ago, isStale, listText } from '../utils/ago'

const SOURCES = [
  { key: 'monzo', label: 'Monzo', at: 'monzo_ok_at', error: 'monzo_error' },
  { key: 't212', label: 'Trading 212', at: 't212_ok_at', error: 't212_error' },
]

// When each linked pot's total last updated, and which pots are typed in by
// hand. Yellow when an update is overdue or went wrong. Hidden until a pot is linked.
export default function PotsUpdated({ userId, pots }) {
  const [sync, setSync] = useState(null)

  useEffect(() => {
    if (!userId) return
    supabase.from('money_sync').select('*').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => setSync(error ? null : data ?? {}))
  }, [userId])

  if (!sync) return null
  const linked = SOURCES
    .map((s) => ({ ...s, names: pots.filter((p) => p.live_source?.startsWith(`${s.key}:`)).map((p) => p.name) }))
    .filter((s) => s.names.length)
  if (!linked.length) return null
  const byHand = pots.filter((p) => !p.live_source).map((p) => p.name)

  return (
    <div className="-mt-3 mb-5 flex flex-col gap-0.5 text-sm text-zinc-400">
      {linked.map((s) => (
        <p key={s.key} className={isStale(sync[s.at]) || sync[s.error] ? 'text-neon-yellow' : ''}>
          {listText(s.names)}: from {s.label}, {sync[s.at] ? `updated ${ago(sync[s.at])}` : 'not updated yet'}
          {sync[s.error] && <span className="block">{sync[s.error]}</span>}
        </p>
      ))}
      {byHand.length > 0 && <p>{listText(byHand)}: typed in by hand</p>}
    </div>
  )
}
