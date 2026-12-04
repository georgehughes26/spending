import { useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import Card from '../Card'
import { dayMonth } from '../../lib/health/dates'
import { kgText, liftText, readableKey, sessionTitle } from '../../lib/health/lifts'
import { GhostButton, inputClass, MainButton, Modal, Note } from './parts'
import SessionEditor from './SessionEditor'

function Change({ value }) {
  const arrow = value.direction > 0 ? '▲ ' : value.direction < 0 ? '▼ ' : ''
  const tone = value.direction > 0
    ? 'text-neon-green'
    : value.direction < 0 ? 'text-neon-red' : 'text-zinc-400'
  return <span className={`whitespace-nowrap ${tone}`}>{arrow && <span aria-hidden="true" className="text-[10px]">{arrow}</span>}{value.label}</span>
}

function EditExercise({ exercise, onSave, onClose }) {
  const [form, setForm] = useState({
    name: exercise.name,
    session: exercise.session,
    target_sets: exercise.target_sets,
    target_reps: exercise.target_reps,
    step_kg: exercise.step_kg ?? '',
  })
  const [error, setError] = useState(null)
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const save = async (e) => {
    e.preventDefault()
    try {
      await onSave(exercise.id, {
        name: form.name.trim(),
        session: form.session.trim() || 'Other',
        target_sets: Number(form.target_sets) || 3,
        target_reps: form.target_reps === '' ? 8 : Math.round(Number(form.target_reps)),
        step_kg: form.step_kg === '' ? null : Number(form.step_kg),
      })
      onClose()
    } catch (err) {
      setError(err.message)
    }
  }

  const fields = [
    ['name', 'Name', 'text'], ['session', 'Session', 'text'], ['target_sets', 'Target sets', 'number'],
    ['target_reps', 'Target reps (0 = AMRAP)', 'number'], ['step_kg', 'Go up by, in kg (optional)', 'number'],
  ]
  return (
    <Modal title="Edit exercise" onClose={onClose}>
      <form onSubmit={save} className="grid grid-cols-2 gap-3">
        {fields.map(([key, label, type], i) => (
          <label key={key} className={`text-sm ${i === 0 ? 'col-span-2' : ''}`}>
            <span className="mb-1 block text-zinc-400">{label}</span>
            <input type={type} min="0" step="any" value={form[key]} onChange={set(key)} className={inputClass} />
          </label>
        ))}
        {error && <p className="col-span-2 text-sm text-neon-red">{error}</p>}
        <div className="col-span-2 flex gap-3">
          <MainButton type="submit" disabled={!form.name.trim()}>Save</MainButton>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
        </div>
      </form>
    </Modal>
  )
}

function Unlinked({ keys, exercises, onSave, onAdd }) {
  const [error, setError] = useState(null)
  const link = async (key, value) => {
    setError(null)
    try {
      if (value === 'new') await onAdd({ name: readableKey(key), session: 'Other', sort_order: 999, garmin_keys: [key] })
      else {
        const e = exercises.find((x) => x.id === value)
        await onSave(e.id, { garmin_keys: [...(e.garmin_keys ?? []), key] })
      }
    } catch (err) {
      setError(err.message)
    }
  }
  return (
    <div className="mb-4 rounded-xl border p-4 border-neon-yellow/30 bg-neon-yellow/10">
      <p className="mb-3 text-sm text-neon-yellow">Your watch uses these names. Pick which exercise each one is. You only do this once.</p>
      <ul className="flex flex-col gap-2">
        {keys.map((key) => (
          <li key={key} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-2">
            <span className="text-sm font-medium text-zinc-100">{readableKey(key)}</span>
            <select aria-label={`Which exercise is ${readableKey(key)}?`} defaultValue="" onChange={(e) => e.target.value && link(key, e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              <option value="new">Add as a new exercise</option>
              {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm text-neon-red">{error}</p>}
    </div>
  )
}

const head = 'px-2 py-2 text-left text-xs font-medium text-zinc-400'
const cell = 'px-2 py-2.5 align-top text-sm text-zinc-300'

// Sessions from the watch waiting for you to check them. They don't count
// until you approve them.
function Waiting({ sessions, onOpen }) {
  return (
    <ul className="mb-4 flex flex-col gap-2">
      {sessions.map((s) => (
        <li key={s.workout.activity_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neon-yellow/30 bg-neon-yellow/10 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-neon-yellow">To check: {sessionTitle(s.workout)}</p>
            <p className="text-xs text-zinc-300">{s.lifts.length} exercise{s.lifts.length === 1 ? '' : 's'} from your watch. Not counted until you approve it.</p>
          </div>
          <MainButton onClick={() => onOpen(s)}>Check and approve</MainButton>
        </li>
      ))}
    </ul>
  )
}

export default function LiftsCard({ groups, unlinked, exercises, sessions = { waiting: [], recent: [] }, onSave, onAdd, onSaveSession }) {
  const [editing, setEditing] = useState(null)
  const [checking, setChecking] = useState(null)
  // A skipped exercise's result is older than the session, so it says when.
  const nameOf = (exercise, now, sessionDate) => (
    <>
      <button type="button" onClick={() => setEditing(exercise)} className="cursor-pointer text-left font-medium underline-offset-2 hover:underline text-zinc-100">
        {exercise.name}
      </button>
      {now && now.date !== sessionDate && <span className="text-xs whitespace-nowrap text-zinc-400"> {dayMonth(now.date)}</span>}
    </>
  )

  return (
    <Card title="Lifts">
      <Note>Your latest approved session, against the one before and your first. Tap an exercise to change its target.</Note>
      {sessions.waiting.length > 0 && <Waiting sessions={sessions.waiting} onOpen={setChecking} />}
      {unlinked.length > 0 && <Unlinked keys={unlinked} exercises={exercises} onSave={onSave} onAdd={onAdd} />}
      {groups.length === 0 && <p className="text-sm text-zinc-400">No exercises yet. They appear once your watch logs a gym session.</p>}
      <div className="flex flex-col gap-6">
        {groups.map((g) => (
          <section key={g.name}>
            <h3 className="mb-1 text-sm font-semibold text-zinc-100">
              {g.name}{g.date && <span className="font-normal text-zinc-400"> · {dayMonth(g.date)}</span>}
            </h3>

            <table className="hidden w-full table-fixed border-collapse md:table">
              <thead>
                <tr className="border-b border-white/10">
                  <th className={`${head} w-[23%] pl-0`}>Exercise</th>
                  <th className={`${head} w-[9%]`}>Kg</th>
                  <th className={`${head} w-[19%]`}>Reps</th>
                  <th className={`${head} w-[12%]`}>vs last</th>
                  <th className={`${head} w-[13%]`}>Since start</th>
                  <th className={`${head} w-[24%]`}>Next time</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map(({ exercise, now, vsLast, vsFirst, next }) => (
                  <tr key={exercise.id} className="border-b last:border-0 border-white/5">
                    <td className={`${cell} pl-0`}>{nameOf(exercise, now, g.date)}</td>
                    {now ? (
                      <>
                        <td className={`${cell} tabular-nums`}>{kgText(now.kg)}</td>
                        <td className={cell}>{liftText(now)}</td>
                        <td className={cell}><Change value={vsLast} /></td>
                        <td className={cell}><Change value={vsFirst} /></td>
                        <td className={cell}>{next}</td>
                      </>
                    ) : <td className={cell} colSpan={5}>Not logged yet</td>}
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-white/10 md:hidden">
              {g.rows.map(({ exercise, now, vsLast, vsFirst, next }) => (
                <li key={exercise.id} className="py-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>{nameOf(exercise, now, g.date)}</span>
                    {now && <span className="shrink-0 font-medium text-zinc-100">{now.kg == null ? 'Bodyweight' : `${kgText(now.kg)} kg`}</span>}
                  </div>
                  {now ? (
                    <>
                      <div className="mt-0.5 text-zinc-400">{liftText(now)}</div>
                      <div className="mt-1 flex flex-wrap gap-x-4 text-zinc-400">
                        <span>Last: <Change value={vsLast} /></span>
                        <span>Start: <Change value={vsFirst} /></span>
                      </div>
                      <div className="mt-1 text-zinc-200">{next}</div>
                    </>
                  ) : <div className="mt-0.5 text-zinc-400">Not logged yet</div>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {sessions.recent.length > 0 && (
        <div className="mt-6 border-t border-white/10 pt-4">
          <h3 className="mb-2 text-sm font-semibold text-zinc-100">Fix a recent session</h3>
          <div className="flex flex-wrap gap-2">
            {sessions.recent.map((s) => (
              <GhostButton key={s.workout.activity_id} onClick={() => setChecking(s)}>{sessionTitle(s.workout)}</GhostButton>
            ))}
          </div>
        </div>
      )}
      <AnimatePresence>{editing && <EditExercise exercise={editing} onSave={onSave} onClose={() => setEditing(null)} />}</AnimatePresence>
      <AnimatePresence>
        {checking && <SessionEditor key={checking.workout.activity_id} session={checking} exercises={exercises} onSave={onSaveSession} onClose={() => setChecking(null)} />}
      </AnimatePresence>
    </Card>
  )
}
