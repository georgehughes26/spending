import { useState } from 'react'
import Card from '../components/Card'
import PotRow from '../components/PotRow'
import FixedCostsCard from '../components/FixedCostsCard'
import BankCard from '../components/BankCard'
import { useAuth } from '../context/AuthContext'
import { useSavingsPots } from '../hooks/useSavingsPots'
import { useSpendingCategories } from '../hooks/useSpendingCategories'
import { useFixedCosts } from '../hooks/useFixedCosts'
import { motion } from 'framer-motion'
import { tapScale } from '../components/motion'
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
    <Card title="Savings Pots" className="mb-5">
      <p className="mb-4 text-sm text-zinc-400">
        These are the pots your monthly leftover splits into. Percentages should add up to 100%.
      </p>
      {pots.length === 0 ? (
        <p className="mb-4 text-sm text-zinc-400">No pots yet.</p>
      ) : (
        <ul className="mb-4 flex flex-col divide-y divide-white/10">
          {pots.map((pot) => (
            <PotRow key={pot.id} pot={pot} onUpdate={updatePot} onDelete={deletePot} />
          ))}
        </ul>
      )}

      {error && <p className="mb-3 text-sm text-neon-red">{error}</p>}

      <form onSubmit={handleAdd} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Pot name"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-zinc-100 outline-none focus:border-neon-green"
        />
        <div className="flex items-center gap-2">
          <div className="flex min-h-11 w-24 items-center rounded-lg border border-white/15 bg-white/5 px-2 text-sm">
            <input
              type="number"
              min="0"
              max="100"
              value={newPct}
              onChange={(e) => setNewPct(e.target.value)}
              placeholder="0"
              className="w-full bg-transparent px-1 text-zinc-100 outline-none"
            />
            <span className="text-zinc-400">%</span>
          </div>
          <motion.button {...tapScale}
            type="submit"
            disabled={adding || !newName.trim()}
            className="min-h-11 flex-1 cursor-pointer rounded-lg bg-neon-green px-4 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-neon-green/85 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
          >
            Add
          </motion.button>
        </div>
      </form>

      <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4 text-sm">
        <span className="text-zinc-400">Total percentage</span>
        <span className={`font-medium ${totalPct === 100 ? 'text-neon-green' : 'text-neon-yellow'}`}>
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
    <Card title="Spending Categories" className="mb-5">
      <p className="mb-4 text-sm text-zinc-400">The categories you log weekly spending against.</p>
      {categories.length === 0 ? (
        <p className="mb-4 text-sm text-zinc-400">No categories yet.</p>
      ) : (
        <ul className="mb-4 flex flex-col divide-y divide-white/10">
          {categories.map((cat) => (
            <li key={cat.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <input
                type="text"
                defaultValue={cat.name}
                onBlur={(e) => {
                  if (e.target.value.trim() && e.target.value !== cat.name) renameCategory(cat.id, e.target.value.trim())
                }}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-3 text-zinc-200 outline-none focus:border-neon-green focus:bg-[var(--surface-dark)]"
              />
              <motion.button {...tapScale}
                type="button"
                onClick={() => deleteCategory(cat.id)}
                className="min-h-11 cursor-pointer rounded-lg px-3 text-sm font-medium text-neon-red transition-colors duration-150 hover:bg-neon-red/10"
              >
                Delete
              </motion.button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={handleAdd} className="flex items-center gap-2">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="e.g. Gifts"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-zinc-100 outline-none focus:border-neon-green"
        />
        <motion.button {...tapScale}
          type="submit"
          disabled={adding || !newName.trim()}
          className="min-h-11 cursor-pointer rounded-lg bg-neon-green px-4 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-neon-green/85 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Add
        </motion.button>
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
    <Card title="Your Data" className="mb-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-zinc-400">
          Download all your spending data as an Excel file: every month, every logged week, fixed costs, and savings pots.
        </p>
        <motion.button
          {...tapScale}
          type="button"
          onClick={handleExport}
          disabled={exporting || !user}
          className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-white/15 px-4 text-sm font-medium text-zinc-300 transition-colors duration-150 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting ? 'Exporting…' : 'Export to Excel'}
        </motion.button>
      </div>
      {error && <p className="mt-3 text-sm text-neon-red">{error}</p>}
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
    <Card title="Full backup" className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-sm text-zinc-400">
          One file with everything: spending, reselling, health and bets. It's private, so keep it somewhere safe.
        </p>
        <motion.button
          {...tapScale}
          type="button"
          onClick={handleBackup}
          disabled={working}
          className="min-h-11 cursor-pointer rounded-lg border border-white/15 px-4 text-sm font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {working ? 'Saving…' : 'Download backup'}
        </motion.button>
      </div>
      {message && <p role="status" className="mt-3 text-sm text-neon-green">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-neon-red">{error}</p>}
    </Card>
  )
}

const MIN_PASSWORD = 12
const passwordClass = 'min-h-11 w-full rounded-lg border border-white/15 bg-white/5 px-3 text-sm text-zinc-100 outline-none focus:border-neon-green'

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
    <form onSubmit={handleSubmit} className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
      <label className="text-sm">
        <span className="mb-1 block text-zinc-400">Current password</span>
        <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={passwordClass} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-zinc-400">New password ({MIN_PASSWORD} or more characters)</span>
        <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} className={passwordClass} />
      </label>
      {error && <p role="alert" className="text-sm text-neon-red sm:col-span-2">{error}</p>}
      <motion.button
        {...tapScale}
        type="submit"
        disabled={saving || !current || next.length < MIN_PASSWORD}
        className="min-h-11 cursor-pointer rounded-lg bg-neon-green px-4 text-sm font-medium text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50 sm:w-fit"
      >
        {saving ? 'Saving…' : 'Change password'}
      </motion.button>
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
    <Card title="Account" className="mb-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-zinc-100">{user?.name}</div>
          <p className="text-sm text-zinc-400">Signed in on this device</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <motion.button
            {...tapScale}
            type="button"
            onClick={() => {
              setChanging((c) => !c)
              setChanged(false)
            }}
            className="min-h-11 cursor-pointer rounded-lg border border-white/15 px-4 text-sm font-medium text-zinc-200 transition-colors duration-150 hover:bg-white/5"
          >
            {changing ? 'Cancel' : 'Change password'}
          </motion.button>
          <motion.button
            {...tapScale}
            type="button"
            onClick={signOut}
            className="min-h-11 cursor-pointer rounded-lg border px-4 text-sm font-medium transition-colors duration-150 border-neon-red/30 text-neon-red hover:bg-neon-red/10"
          >
            Sign out
          </motion.button>
        </div>
      </div>
      {changed && <p role="status" className="mt-3 text-sm text-neon-green">Password changed. Your other devices are signed out.</p>}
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
    <div className="mx-auto max-w-4xl px-6 py-6">
      <div className="mb-6">
        <h2 className="text-lg font-semibold text-zinc-100">Settings</h2>
        <p className="mt-1 text-sm text-zinc-400">Manage your pots, categories, and fixed costs any time.</p>
      </div>

      <PotsCard />
      <BankCard userId={user?.id} />
      <CategoriesCard />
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
      <ExportCard />
      <BackupCard />
      <AccountCard />
    </div>
  )
}
