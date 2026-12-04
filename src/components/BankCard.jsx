import { useCallback, useEffect, useState } from 'react'
import Card from './Card'
import { inputClass } from './health/parts'
import { supabase } from '../lib/supabaseClient'
import { formatGBP } from '../utils/format'

function ago(time) {
  if (!time) return null
  const mins = Math.round((Date.now() - Date.parse(time)) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 1440) return `${Math.floor(mins / 60)} h ago`
  return `${Math.floor(mins / 1440)} days ago`
}

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

// Monzo and Trading 212: when they last updated, and which savings pot
// follows which balance. Linked pots update by themselves every 30 minutes.
export default function BankCard({ userId }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(null)

  const load = useCallback(async () => {
    if (!userId) return
    try {
      const [sync, balances, pots] = await Promise.all([
        read(supabase.from('money_sync').select('*').eq('user_id', userId).maybeSingle()),
        read(supabase.from('live_balances').select('*').eq('user_id', userId).order('source').order('name')),
        read(supabase.from('savings_pots').select('id, name, live_source').eq('user_id', userId).order('sort_order')),
      ])
      setData({ sync, balances, pots })
      setError(null)
    } catch (err) {
      setError(err.message)
    }
  }, [userId])

  useEffect(() => {
    load()
  }, [load])

  const link = async (pot, value) => {
    setSaved(null)
    try {
      await read(supabase.from('savings_pots').update({ live_source: value || null }).eq('id', pot.id))
      setSaved(value ? `${pot.name} now follows that balance. It updates at the next sync, within 30 minutes.` : `${pot.name} is typed in by hand again.`)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  const line = (name, ok, problem) => (
    <p className="text-sm text-zinc-300">
      {name}: {ok ? `updated ${ago(ok)}` : 'not connected yet'}
      {problem && <span className="block text-neon-yellow">{problem}</span>}
    </p>
  )

  return (
    <Card title="Bank connections" className="mb-5">
      {error ? (
        <p className="text-sm text-neon-red">Couldn't load: {error}. If this says a table or column is missing, run supabase/migration_money.sql in the Supabase SQL Editor.</p>
      ) : !data ? (
        <p className="text-sm text-zinc-400">Loading…</p>
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-1">
            {line('Monzo', data.sync?.monzo_ok_at, data.sync?.monzo_error)}
            {line('Trading 212', data.sync?.t212_ok_at, data.sync?.t212_error)}
          </div>
          <h3 className="mb-1 text-sm font-semibold text-zinc-100">Savings pots</h3>
          <p className="mb-3 text-sm text-zinc-400">Pick the balance each pot follows. Linked pots update by themselves. The rest stay typed in by hand.</p>
          <ul className="flex flex-col gap-3">
            {data.pots.map((pot) => (
              <li key={pot.id} className="grid grid-cols-1 items-center gap-1 sm:grid-cols-2 sm:gap-3">
                <span className="text-sm font-medium text-zinc-100">{pot.name}</span>
                <select aria-label={`Balance for ${pot.name}`} value={pot.live_source ?? ''} onChange={(e) => link(pot, e.target.value)} className={inputClass}>
                  <option value="">Typed in by hand</option>
                  {data.balances.map((b) => (
                    <option key={`${b.source}:${b.account}`} value={`${b.source}:${b.account}`}>{b.name} · {formatGBP(Number(b.balance), { pence: true })}</option>
                  ))}
                  {pot.live_source && !data.balances.some((b) => `${b.source}:${b.account}` === pot.live_source) && <option value={pot.live_source}>No longer found</option>}
                </select>
              </li>
            ))}
          </ul>
          {data.balances.length === 0 && <p className="mt-3 text-sm text-zinc-400">Balances show here once Monzo or Trading 212 has updated.</p>}
          {saved && <p className="mt-3 text-sm text-neon-green" role="status">{saved}</p>}
        </>
      )}
    </Card>
  )
}
