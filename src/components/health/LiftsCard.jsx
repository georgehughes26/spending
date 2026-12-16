import { useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Panel } from '../greyhounds/ui'
import { MainButton, Modal, SmallButton } from '../bets/parts'
import { FIELD } from '../bets/look'
import { dayMonth } from '../../lib/health/dates'
import { kgText, liftText, readableKey, sessionTitle } from '../../lib/health/lifts'
import { Note, PartLabel, Title } from './look'
import SessionEditor from './SessionEditor'

function Change({ value }) {
  const arrow = value.direction > 0 ? '▲ ' : value.direction < 0 ? '▼ ' : ''
  const tone = value.direction > 0
    ? 'text-[#3DDC97]'
    : value.direction < 0 ? 'text-[#FF7A7A]' : 'text-[#9BA1AE]'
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
      <form onSubmit={save} className="grid grid-cols-2 gap-x-3 gap-y-4">
        {fields.map(([key, label, type], i) => (
          <label key={key} className={`min-w-0 ${i === 0 ? 'col-span-2' : ''}`}>
            <span className="mb-1.5 block text-[13px] text-[#9BA1AE]">{label}</span>
            <input type={type} min="0" step="any" value={form[key]} onChange={set(key)} className={FIELD} />
          </label>
        ))}
        {error && <p className="col-span-2 text-[13px] text-[#FF7A7A]">{error}</p>}
        <div className="col-span-2 mt-1 flex flex-wrap items-center gap-2.5 border-t border-[#1E2129] pt-4">
          <MainButton type="submit" disabled={!form.name.trim()}>Save</MainButton>
          <SmallButton className="min-h-10" onClick={onClose}>Cancel</SmallButton>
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
    <div className="mb-5 rounded-xl border border-[rgb(245_184_65/0.35)] bg-[rgb(245_184_65/0.07)] p-4">
      <p className="mb-3 text-sm text-[#F5C661]">Your watch uses these names. Pick which exercise each one is. You only do this once.</p>
      <ul className="flex flex-col gap-2">
        {keys.map((key) => (
          <li key={key} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-2">
            <span className="text-sm font-semibold">{readableKey(key)}</span>
            <select aria-label={`Which exercise is ${readableKey(key)}?`} defaultValue="" onChange={(e) => e.target.value && link(key, e.target.value)} className={`${FIELD} cursor-pointer`}>
              <option value="">Choose…</option>
              <option value="new">Add as a new exercise</option>
              {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-[13px] text-[#FF7A7A]">{error}</p>}
    </div>
  )
}

const head = 'px-2 py-2.5 text-left text-xs font-semibold text-[#6E7584]'
const cell = 'px-2 py-3 align-top text-[13px] text-[#C9CEDA]'

// Sessions from the watch waiting for you to check them. They don't count
// until you approve them.
function Waiting({ sessions, onOpen }) {
  return (
    <ul className="mb-5 flex flex-col gap-2">
      {sessions.map((s) => (
        <li key={s.workout.activity_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgb(245_184_65/0.35)] bg-[rgb(245_184_65/0.07)] p-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#F5C661]">To check: {sessionTitle(s.workout)}</p>
            <p className="mt-0.5 text-xs text-[#C9CEDA]">{s.lifts.length} exercise{s.lifts.length === 1 ? '' : 's'} from your watch. Not counted until you approve it.</p>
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
      <button type="button" onClick={() => setEditing(exercise)} className="cursor-pointer text-left font-semibold text-[#E8EAF0] decoration-[#8EA2FF] underline-offset-[3px] hover:underline">
        {exercise.name}
      </button>
      {now && now.date !== sessionDate && <span className="text-xs whitespace-nowrap text-[#6E7584]"> {dayMonth(now.date)}</span>}
    </>
  )

  return (
    <Panel className="p-5 sm:p-6">
      <Title>Lifts</Title>
      <Note className="mb-5">Your latest approved session, against the one before and your first. Tap an exercise to change its target.</Note>
      {sessions.waiting.length > 0 && <Waiting sessions={sessions.waiting} onOpen={setChecking} />}
      {unlinked.length > 0 && <Unlinked keys={unlinked} exercises={exercises} onSave={onSave} onAdd={onAdd} />}
      {groups.length === 0 && <p className="text-sm text-[#9BA1AE]">No exercises yet. They appear once your watch logs a gym session.</p>}
      <div className="flex flex-col">
        {groups.map((g, i) => (
          <section key={g.name} className={i ? 'mt-6 border-t border-[#1A1D24] pt-5' : ''}>
            <PartLabel>
              {g.name}{g.date && <span className="font-medium tracking-normal normal-case text-[#6E7584]"> · {dayMonth(g.date)}</span>}
            </PartLabel>

            <table className="mt-1.5 hidden w-full table-fixed border-collapse md:table">
              <thead>
                <tr className="border-b border-[#1A1D24]">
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
                  <tr key={exercise.id} className="border-b border-[#1A1D24] last:border-0">
                    <td className={`${cell} pl-0`}>{nameOf(exercise, now, g.date)}</td>
                    {now ? (
                      <>
                        <td className={`${cell} gh-num`}>{kgText(now.kg)}</td>
                        <td className={`${cell} gh-num`}>{liftText(now)}</td>
                        <td className={cell}><Change value={vsLast} /></td>
                        <td className={cell}><Change value={vsFirst} /></td>
                        <td className={cell}>{next}</td>
                      </>
                    ) : <td className={cell} colSpan={5}>Not logged yet</td>}
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="mt-1 divide-y divide-[#1A1D24] md:hidden">
              {g.rows.map(({ exercise, now, vsLast, vsFirst, next }) => (
                <li key={exercise.id} className="py-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>{nameOf(exercise, now, g.date)}</span>
                    {now && <span className="gh-num shrink-0 font-semibold">{now.kg == null ? 'Bodyweight' : `${kgText(now.kg)} kg`}</span>}
                  </div>
                  {now ? (
                    <>
                      <div className="gh-num mt-0.5 text-[13px] text-[#9BA1AE]">{liftText(now)}</div>
                      <div className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-[#9BA1AE]">
                        <span>Last: <Change value={vsLast} /></span>
                        <span>Start: <Change value={vsFirst} /></span>
                      </div>
                      <div className="mt-1 text-[13px] text-[#C9CEDA]">{next}</div>
                    </>
                  ) : <div className="mt-0.5 text-[13px] text-[#6E7584]">Not logged yet</div>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {sessions.recent.length > 0 && (
        <div className="mt-6 border-t border-[#1A1D24] pt-5">
          <h3 className="mb-2.5 text-[15px] font-semibold">Fix a recent session</h3>
          <div className="flex flex-wrap gap-2">
            {sessions.recent.map((s) => (
              <SmallButton key={s.workout.activity_id} onClick={() => setChecking(s)}>{sessionTitle(s.workout)}</SmallButton>
            ))}
          </div>
        </div>
      )}
      <AnimatePresence>{editing && <EditExercise exercise={editing} onSave={onSave} onClose={() => setEditing(null)} />}</AnimatePresence>
      <AnimatePresence>
        {checking && <SessionEditor key={checking.workout.activity_id} session={checking} exercises={exercises} onSave={onSaveSession} onClose={() => setChecking(null)} />}
      </AnimatePresence>
    </Panel>
  )
}
