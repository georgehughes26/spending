import { useMemo, useState } from 'react'
import { NEW_EXERCISE, readableKey, SESSION_ORDER, sessionBlocks, sessionTitle, sessionToSave } from '../../lib/health/lifts'
import { MainButton, Modal, SmallButton } from '../bets/parts'
import { FIELD } from '../bets/look'
import { Note } from './look'

const textButton = 'min-h-9 cursor-pointer text-xs font-semibold underline-offset-[3px] hover:underline disabled:opacity-50'

// Your exercises grouped by session, for the "which exercise is this" lists.
function ExerciseOptions({ exercises }) {
  const groups = useMemo(() => {
    const map = new Map()
    for (const e of [...exercises].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
      map.set(e.session, [...(map.get(e.session) ?? []), e])
    }
    const rank = (s) => (SESSION_ORDER.includes(s) ? SESSION_ORDER.indexOf(s) : 99)
    return [...map].sort((a, b) => rank(a[0]) - rank(b[0]))
  }, [exercises])
  return groups.map(([session, list]) => (
    <optgroup key={session} label={session}>
      {list.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </optgroup>
  ))
}

// Check a gym session before it counts: which exercise each block of sets
// really was (the watch gets this wrong when you do them in a different
// order), and the weights and reps. Approving saves it as you left it.
export default function SessionEditor({ session, exercises, onSave, onClose }) {
  const { workout } = session
  const approved = Boolean(workout.approved_at)
  const [blocks, setBlocks] = useState(() => sessionBlocks(exercises, session.lifts))
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)

  const change = (i, fn) => setBlocks((list) => list.map((b, n) => (n === i ? fn(b) : b)))
  const setField = (i, s, key, value) => change(i, (b) => ({ ...b, sets: b.sets.map((x, n) => (n === s ? { ...x, [key]: value } : x)) }))
  const addSet = (i) => change(i, (b) => ({ ...b, sets: [...b.sets, { ...(b.sets.at(-1) ?? { kg: '', reps: '' }) }] }))
  const removeSet = (i, s) => change(i, (b) => ({ ...b, sets: b.sets.filter((_, n) => n !== s) }))
  const removeBlock = (i) => setBlocks((list) => list.filter((_, n) => n !== i))
  const addBlock = () => setBlocks((list) => [...list, { key: `added-${Date.now()}`, exerciseId: '', watchName: null, sets: [{ kg: '', reps: '' }] }])

  const save = async (lifts, learn, create) => {
    setBusy(true)
    setError(null)
    try {
      await onSave(workout.activity_id, lifts, learn, create)
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const approve = () => {
    const out = sessionToSave(blocks, exercises, workout.name)
    if (out.error) return setError(out.error)
    save(out.lifts, out.learn, out.create)
  }

  return (
    <Modal title={sessionTitle(workout)} onClose={onClose}>
      {!approved && <Note>Only counts towards your lifts once approved.</Note>}

      <div className="flex flex-col gap-3">
        {blocks.map((b, i) => {
          const chosen = exercises.find((e) => e.id === b.exerciseId)
          const typing = b.exerciseId === NEW_EXERCISE
          const label = chosen?.name ?? ((typing && b.newName?.trim()) || (b.watchName ? readableKey(b.watchName) : 'new exercise'))
          return (
            <section key={b.key} className="rounded-xl border border-gh-line bg-gh-inset p-3">
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Which exercise is this? Watch said ${b.watchName ? readableKey(b.watchName) : 'nothing'}`}
                  value={b.exerciseId}
                  onChange={(e) => change(i, (x) => ({ ...x, exerciseId: e.target.value }))}
                  className={`${FIELD} cursor-pointer font-semibold`}
                >
                  <option value="">Choose the exercise…</option>
                  <option value={NEW_EXERCISE}>Not listed? Type it in</option>
                  <ExerciseOptions exercises={exercises} />
                </select>
                <button type="button" onClick={() => removeBlock(i)} aria-label={`Remove ${label}`} className={`${textButton} shrink-0 px-1 text-gh-red`}>Remove</button>
              </div>
              {typing && (
                <input
                  autoFocus
                  value={b.newName ?? ''}
                  onChange={(e) => change(i, (x) => ({ ...x, newName: e.target.value }))}
                  placeholder="Its name, e.g. Rear delt fly"
                  aria-label="Name of the exercise"
                  maxLength={60}
                  className={`${FIELD} mt-2`}
                />
              )}
              {b.watchName && !chosen?.garmin_keys?.includes(b.watchName) && (
                <p className="mt-1.5 text-xs text-gh-muted">Watch said: {readableKey(b.watchName)}</p>
              )}

              <ul className="mt-2 flex flex-col gap-2">
                {b.sets.map((s, n) => (
                  <li key={n} className="grid grid-cols-[2.75rem_1fr_1fr_auto] items-center gap-2 text-sm">
                    <span className="text-xs text-gh-muted">Set {n + 1}</span>
                    <label className="flex items-center gap-1.5">
                      <input
                        inputMode="decimal" placeholder="Body" value={s.kg}
                        onChange={(e) => setField(i, n, 'kg', e.target.value)}
                        aria-label={`${label}, set ${n + 1}, kg`} className={`${FIELD} gh-num`}
                      />
                      <span className="text-xs text-gh-muted">kg</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        inputMode="numeric" value={s.reps}
                        onChange={(e) => setField(i, n, 'reps', e.target.value)}
                        aria-label={`${label}, set ${n + 1}, reps`} className={`${FIELD} gh-num`}
                      />
                      <span className="text-xs text-gh-muted">reps</span>
                    </label>
                    <button type="button" onClick={() => removeSet(i, n)} aria-label={`Remove set ${n + 1} of ${label}`} className="flex h-11 w-9 cursor-pointer items-center justify-center rounded-lg text-gh-muted transition-colors duration-150 hover:bg-gh-hover hover:text-gh-ink">
                      <span aria-hidden="true">×</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => addSet(i)} className={`${textButton} mt-1 text-gh-accent`}>+ Add set</button>
            </section>
          )
        })}
        <div><SmallButton onClick={addBlock}>+ Add exercise</SmallButton></div>
      </div>

      {error && <p className="mt-3 text-[13px] text-gh-red" role="alert">{error}</p>}

      {discarding ? (
        <div className="mt-5 rounded-xl border border-[rgb(255_100_112/0.35)] bg-[rgb(255_100_112/0.07)] p-4">
          <p className="mb-3 text-sm">Its sets will be removed and it won't count towards your lifts.</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => save([], [])}
              className="min-h-10 cursor-pointer rounded-[10px] bg-gh-red px-4 text-sm font-semibold text-[#0A0F1C] transition-colors duration-150 hover:bg-[#FF8E96] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Don't count it
            </button>
            <SmallButton className="min-h-10" disabled={busy} onClick={() => setDiscarding(false)}>Keep it</SmallButton>
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-gh-line pt-4">
          <MainButton disabled={busy} onClick={approve}>{busy ? 'Saving…' : approved ? 'Save' : 'Approve'}</MainButton>
          <SmallButton className="min-h-10" disabled={busy} onClick={onClose}>Cancel</SmallButton>
          <button type="button" disabled={busy} onClick={() => setDiscarding(true)} className={`${textButton} gh-quiet ml-auto text-gh-muted`}>Don't count this session</button>
        </div>
      )}
    </Modal>
  )
}
