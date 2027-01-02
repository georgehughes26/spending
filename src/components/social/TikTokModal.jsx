import { useState } from 'react'
import { MainButton, Modal, SmallButton } from '../bets/parts'
import { FIELD } from '../bets/look'
import { count, dayName, ukClock, ukDay, ukTime } from '../../lib/social'

// [field, label, whole numbers only, highest allowed]
const NUMBERS = [
  ['views', 'Views', true],
  ['likes', 'Likes', true],
  ['comments', 'Comments', true],
  ['shares', 'Shares', true],
  ['saves', 'Saves', true],
  ['avg_watch_s', 'Average watch (seconds)', false],
  ['full_watch_pct', 'Watched to the end (%)', false, 100],
]
const NEW = 'new'

function Field({ label, hint, className = '', ...input }) {
  return (
    <label className={`min-w-0 ${className}`}>
      <span className="mb-1.5 block text-[13px] text-gh-muted">{label}</span>
      <input {...input} className={`${FIELD} ${input.type === 'number' ? 'gh-num' : ''}`} />
      {hint && <span className="mt-1 block text-xs text-gh-faint">{hint}</span>}
    </label>
  )
}

// TikTok's numbers, typed in from the app, against one of the videos (or a new one). An empty box leaves that
// number as it was; each shows the last one typed in.
export default function TikTokModal({ videos, start, followers, onSave, onClose }) {
  const firstKey = start ?? videos.find((v) => !v.posts.tiktok)?.key ?? videos[0]?.key ?? NEW
  const [key, setKey] = useState(firstKey)
  const video = videos.find((v) => v.key === key)
  const post = video?.posts.tiktok
  const today = ukDay(Date.now())
  const [day, setDay] = useState(today)
  const [title, setTitle] = useState('')
  const [time, setTime] = useState(() => (post ? ukClock(Date.parse(post.posted_at)) : video ? ukClock(video.postedAt) : '18:00'))
  const [form, setForm] = useState({})
  const [follow, setFollow] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const pick = (k) => {
    setKey(k)
    const v = videos.find((x) => x.key === k)
    setTime(v?.posts.tiktok ? ukClock(Date.parse(v.posts.tiktok.posted_at)) : v ? ukClock(v.postedAt) : '18:00')
  }

  const save = async (e) => {
    e.preventDefault()
    const numbers = {}
    for (const [field, label, whole, top] of NUMBERS) {
      const raw = (form[field] ?? '').trim()
      if (raw === '') continue
      const n = Number(raw.replace(/,/g, ''))
      if (!Number.isFinite(n) || n < 0 || (whole && !Number.isInteger(n)) || (top != null && n > top)) {
        return setError(`${label.replace(/ \(.*\)/, '')} needs to be ${whole ? 'a whole number' : 'a number'}${top != null ? ` up to ${top}` : ''}.`)
      }
      numbers[field] = n
    }
    const f = follow.trim() === '' ? null : Number(follow.replace(/,/g, ''))
    if (f != null && !(Number.isInteger(f) && f >= 0)) return setError('Followers needs to be a whole number.')
    if (Object.keys(numbers).length === 0 && f == null) return setError('Type in at least one number.')
    if (key === NEW && Object.keys(numbers).length > 0 && !day) return setError('Say which day it went up.')
    const videoKey = key === NEW ? day : key
    const videoDay = key === NEW ? day : video.day
    setSaving(true)
    try {
      await onSave({ key: videoKey, postedAt: ukTime(videoDay, time || '18:00'), title: key === NEW ? title.trim() : null, numbers, followers: f })
      onClose()
    } catch (err) {
      setError(`Couldn't save: ${err.message}`)
      setSaving(false)
    }
  }

  return (
    <Modal title="TikTok numbers" onClose={onClose}>
      <form onSubmit={save} className="grid grid-cols-2 gap-x-3 gap-y-4">
        <label className="col-span-2 min-w-0">
          <span className="mb-1.5 block text-[13px] text-gh-muted">Video</span>
          <select value={key} onChange={(e) => pick(e.target.value)} className={`${FIELD} cursor-pointer`}>
            {videos.map((v) => (
              <option key={v.key} value={v.key}>
                {dayName(v.postedAt)} · {v.title}
              </option>
            ))}
            <option value={NEW}>Another video</option>
          </select>
        </label>
        {key === NEW && (
          <>
            <Field label="Day it went up" type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
            <Field label="What it's called" type="text" value={title} placeholder="Optional" onChange={(e) => setTitle(e.target.value)} />
          </>
        )}
        <Field label="Time it went up on TikTok" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        <span aria-hidden="true" />
        {NUMBERS.map(([field, label, whole]) => (
          <Field
            key={field}
            label={label}
            type="number"
            inputMode={whole ? 'numeric' : 'decimal'}
            min={0}
            step={whole ? 1 : 'any'}
            value={form[field] ?? ''}
            placeholder={post?.[field] != null ? `Last ${count(Number(post[field]))}` : ''}
            onChange={(e) => setForm((x) => ({ ...x, [field]: e.target.value }))}
          />
        ))}
        <Field
          className="col-span-2 border-t border-gh-line pt-4"
          label="Followers on TikTok now"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={follow}
          placeholder={followers != null ? `Last ${count(followers)}` : ''}
          onChange={(e) => setFollow(e.target.value)}
        />
        {error && <p role="alert" className="col-span-2 text-[13px] text-gh-red">{error}</p>}
        <div className="col-span-2 mt-1 flex flex-wrap items-center gap-2.5 border-t border-gh-line pt-4">
          <MainButton type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</MainButton>
          <SmallButton className="min-h-10" onClick={onClose}>Cancel</SmallButton>
        </div>
      </form>
    </Modal>
  )
}
