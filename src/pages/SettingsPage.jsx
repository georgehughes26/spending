import { useState } from 'react'
import Card from '../components/Card'
import PotRow from '../components/PotRow'
import FixedCostsCard from '../components/FixedCostsCard'
import BankCard from '../components/BankCard'
import { useAuth } from '../context/AuthContext'
import { useSavingsPots } from '../hooks/useSavingsPots'
import { useSpendingCategories } from '../hooks/useSpendingCategories'
import { useFixedCosts } from '../hooks/useFixedCosts'
import { GhostButton, inputClass, MainButton } from '../components/health/parts'
import { exportSpendingToExcel } from '../utils/spendingExport'
import { downloadFullBackup } from '../utils/fullBackup'

function PotsCard() {
  const { user } = useAuth()
  const { pots, addPot, updatePot, deletePot } = useSavingsPots(user?.id)
  const [newName, setNewName] = useState('')
  const [newPct, setNewPct] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState(null)

  const totalPct = pots.reduce((t, p) => t + p.percentage * 100, 0)

  const handleAdd = async (e) => {
    e.preventDefault()
    if (!newName.trim()) return
    setAdding(true)
    setError(null)
    try {
      await addPot({ name: newName.trim(), percentage: (Number(newPct) || 0) / 100, startingBalance: 0 })
      setNewName('')
      setNewPct('')
    } catch (err) {
      setError(err.message)
    } finally {
      setAdding(false)
    }
  }

  return (
    <Card title="Savings Pots">
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
        These are the pots your monthly leftover splits into. Percentages should add up to 100%.
      </p>
      {pots.length === 0 ? (
        <p className="mb-4 text-[13px] text-gh-faint">No pots yet.</p>
      ) : (
        <ul className="mb-4 flex flex-col divide-y divide-gh-divider">
          {pots.map((pot) => (
            <PotRow key={pot.id} pot={pot} onUpdate={updatePot} onDelete={deletePot} />
          ))}
        </ul>
      )}

      {error && <p className="mb-3 text-[13px] text-gh-red">{error}</p>}

      <form onSubmit={handleAdd} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          aria-label="New pot name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Pot name"
          className={`${inputClass} sm:flex-1`}
        />
        <div className="flex items-center gap-2">
          <div className="flex min-h-11 w-24 shrink-0 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
            <input
              type="number"
              min="0"
              max="100"
              aria-label="New pot's % of leftover"
              value={newPct}
              onChange={(e) => setNewPct(e.target.value)}
              placeholder="0"
              className="gh-num w-full min-w-0 bg-transparent text-gh-ink outline-none"
            />
            <span className="gh-num text-gh-muted">%</span>
          </div>
          <MainButton type="submit" disabled={adding || !newName.trim()} className="min-h-11 flex-1 sm:flex-none">
            Add
          </MainButton>
        </div>
      </form>

      <div className="mt-4 flex items-center justify-between border-t border-gh-line pt-4 text-sm">
        <span className="text-gh-muted">Total percentage</span>
        <span className={`gh-num font-semibold ${totalPct === 100 ? 'text-gh-green' : 'text-gh-amber'}`}>
          {totalPct}%
        </span>
      </div>
    </Card>
  )
}

function CategoriesCard() {
  const { user } = useAuth()
  const { categories, addCategory, renameCategory, deleteCategory } = useSpendingCategories(user?.id)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)

  const handleAdd = async (e) => {
    e.preventDefault()
    if (!newName.trim()) return
    setAdding(true)
    try {
      await addCategory(newName.trim())
      setNewName('')
    } finally {
      setAdding(false)
    }
  }

  return (
    <Card title="Spending Categories">
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">The categories you log weekly spending against. Tap or click a name to rename it.</p>
      {categories.length === 0 ? (
        <p className="mb-4 text-[13px] text-gh-faint">No categories yet.</p>
      ) : (
        <ul className="mb-4 flex flex-col divide-y divide-gh-divider">
          {categories.map((cat) => (
            <li key={cat.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <input
                type="text"
                aria-label={`Rename ${cat.name}`}
                defaultValue={cat.name}
                onBlur={(e) => {
                  if (e.target.value.trim() && e.target.value !== cat.name) renameCategory(cat.id, e.target.value.trim())
                }}
                className="-ml-3 min-h-11 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-3 text-gh-soft outline-none transition-colors duration-150 hover:border-gh-line focus:border-gh-accent focus:bg-gh-field focus:text-gh-ink"
              />
              <button
                type="button"
                onClick={() => deleteCategory(cat.id)}
                className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={handleAdd} className="flex items-center gap-2">
        <input
          type="text"
          aria-label="New category"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="e.g. Gifts"
          className={`${inputClass} flex-1`}
        />
        <MainButton type="submit" disabled={adding || !newName.trim()} className="min-h-11">
          Add
        </MainButton>
      </form>
    </Card>
  )
}

function ExportCard() {
  const { user } = useAuth()
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState(null)

  const handleExport = async () => {
    setExporting(true)
    setError(null)
    try {
      await exportSpendingToExcel(user.id)
    } catch (err) {
      setError(err.message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <Card title="Your Data" className="h-full">
      <div className="flex flex-col items-start gap-4">
        <p className="text-[13px] text-gh-muted">
          Download all your spending data as an Excel file: every month, every logged week, fixed costs, and savings pots.
        </p>
        <GhostButton onClick={handleExport} disabled={exporting || !user}>
          {exporting ? 'Exporting…' : 'Export to Excel'}
        </GhostButton>
      </div>
      {error && <p className="mt-3 text-[13px] text-gh-red">{error}</p>}
    </Card>
  )
}

function BackupCard() {
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  const handleBackup = async () => {
    setWorking(true)
    setMessage(null)
    setError(null)
    try {
      const rows = await downloadFullBackup()
      setMessage(`Saved ${rows.toLocaleString('en-GB')} rows.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setWorking(false)
    }
  }

  return (
    <Card title="Full backup" className="h-full">
      <div className="flex flex-col items-start gap-4">
        <p className="text-[13px] text-gh-muted">
          One file with everything: spending, reselling, health and bets. It's private, so keep it somewhere safe.
        </p>
        <GhostButton onClick={handleBackup} disabled={working}>
          {working ? 'Saving…' : 'Download backup'}
        </GhostButton>
      </div>
      {message && <p role="status" className="mt-3 text-[13px] text-gh-green">{message}</p>}
      {error && <p role="alert" className="mt-3 text-[13px] text-gh-red">{error}</p>}
    </Card>
  )
}

const MIN_PASSWORD = 12

function PasswordForm({ onDone }) {
  const { changePassword } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await changePassword(current, next)
      onDone()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-4 grid gap-3 border-t border-gh-line pt-4 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1.5 block text-[13px] text-gh-muted">Current password</span>
        <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-[13px] text-gh-muted">New password ({MIN_PASSWORD} or more characters)</span>
        <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
      </label>
      {error && <p role="alert" className="text-[13px] text-gh-red sm:col-span-2">{error}</p>}
      <MainButton type="submit" disabled={saving || !current || next.length < MIN_PASSWORD} className="min-h-11 sm:w-fit">
        {saving ? 'Saving…' : 'Change password'}
      </MainButton>
    </form>
  )
}

// The sidebar's own sign-out button is desktop-only (it lives in a
// lg:block-only footer), so this is the only way to sign out on mobile --
// it needs to exist here regardless of screen size.
function AccountCard() {
  const { user, signOut } = useAuth()
  const [changing, setChanging] = useState(false)
  const [changed, setChanged] = useState(false)

  return (
    <Card title="Account">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-gh-ink">{user?.name}</div>
          <p className="text-[13px] text-gh-muted">Signed in on this device</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <GhostButton
            onClick={() => {
              setChanging((c) => !c)
              setChanged(false)
            }}
          >
            {changing ? 'Cancel' : 'Change password'}
          </GhostButton>
          <button
            type="button"
            onClick={signOut}
            className="min-h-10 cursor-pointer rounded-full border border-gh-red/35 px-4 text-[13px] font-semibold text-gh-red transition-colors duration-150 hover:bg-gh-red/10"
          >
            Sign out
          </button>
        </div>
      </div>
      {changed && <p role="status" className="mt-3 text-[13px] text-gh-green">Password changed. Your other devices are signed out.</p>}
      {changing && (
        <PasswordForm
          onDone={() => {
            setChanging(false)
            setChanged(true)
          }}
        />
      )}
    </Card>
  )
}

export default function SettingsPage() {
  const { user } = useAuth()
  const { costs, addCost, updateCost, deleteCost } = useFixedCosts(user?.id)
  const ongoingCosts = costs.filter((c) => !c.end_month)
  const ongoingTotal = ongoingCosts.reduce((t, c) => t + (Number(c.amount) || 0), 0)

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-5 px-4 pt-7 pb-16 sm:px-6">
      <header>
        <h2 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Settings</h2>
        <p className="mt-1.5 text-gh-muted">Manage your pots, categories, and fixed costs any time.</p>
      </header>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <PotsCard />
          <CategoriesCard />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <BankCard userId={user?.id} />
          <FixedCostsCard
            costs={ongoingCosts}
            total={ongoingTotal}
            addCost={addCost}
            updateCost={updateCost}
            onRemove={deleteCost}
            removeLabel="Delete"
            showRange
            description="Costs still applying each month. New ones start from this month onward. Deleting here removes a cost completely, including past months, so use it only to fix a mistake."
            emptyLabel="No ongoing fixed costs."
          />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <ExportCard />
        <BackupCard />
      </div>
      <AccountCard />
    </div>
  )
}
