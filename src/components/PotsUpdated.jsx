import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { ago, isStale } from '../utils/ago'

const SOURCES = [
  { key: 'monzo', label: 'Monzo', at: 'monzo_ok_at', error: 'monzo_error' },
  { key: 't212', label: 'Trading 212', at: 't212_ok_at', error: 't212_error' },
]

// When Monzo and Trading 212 last updated the pot totals, in one short line.
// Yellow when an update is overdue or went wrong. Hidden until a pot is linked.
export default function PotsUpdated({ userId, pots }) {
  const [sync, setSync] = useState(null)

  useEffect(() => {
    if (!userId) return
    supabase.from('money_sync').select('*').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => setSync(error ? null : data ?? {}))
  }, [userId])

  if (!sync) return null
  const linked = SOURCES.filter((s) => pots.some((p) => p.live_source?.startsWith(`${s.key}:`)))
  if (!linked.length) return null

  return (
    <p className="-mt-3 mb-5 flex flex-wrap gap-x-4 text-sm text-zinc-400">
      {linked.map((s) => {
        const late = isStale(sync[s.at]) || sync[s.error]
        return (
          <span key={s.key} title={sync[s.error] ?? undefined} className={late ? 'text-neon-yellow' : ''}>
            {s.label}: {sync[s.at] ? ago(sync[s.at]) : 'not updated yet'}{sync[s.error] ? ' (problem, see Settings)' : ''}
          </span>
        )
      })}
    </p>
  )
}
