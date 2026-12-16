import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Card from '../components/Card'
import NumberField from '../components/NumberField'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'
import { formatGBP } from '../utils/format'
import { GhostButton, inputClass, MainButton } from '../components/health/parts'
import { SmallButton } from '../components/bets/parts'

const DEFAULT_CATEGORIES = ['Food', 'Drinking', 'Shopping', 'Entertainment', 'Transport', 'Health', 'Other']

function emptyPot() {
  return { name: '', percentage: 0, startingBalance: 0, target: '', targetDate: '' }
}

function PotsStep({ pots, setPots }) {
  const totalPct = pots.reduce((t, p) => t + (Number(p.percentage) || 0), 0)

  const update = (i, key) => (value) => {
    setPots((prev) => prev.map((p, idx) => (idx === i ? { ...p, [key]: value } : p)))
  }

  return (
    <Card title="Your savings pots">
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
        List the pots you save into (LISA, cash, investments, whatever you've got), how much is in each right
        now, and what % of your monthly leftover should go into it. Percentages need to add up to 100%.
      </p>
      <p className="mb-4 max-w-[70ch] text-[13px] text-gh-muted">
        Each month you'll enter the pot's real closing balance, so growth or loss shows up automatically.
        Contributions get tracked separately as their own dashboard stat.
      </p>
      <div className="flex flex-col gap-4">
        {pots.map((pot, i) => (
          <div key={i} className="rounded-xl border border-gh-line bg-gh-inset p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <input
                type="text"
                value={pot.name}
                onChange={(e) => update(i, 'name')(e.target.value)}
                placeholder="Pot name, e.g. LISA"
                aria-label="Pot name"
                className={`${inputClass} flex-1`}
              />
              <button
                type="button"
                onClick={() => setPots((prev) => prev.filter((_, idx) => idx !== i))}
                className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
              >
                Remove
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-[13px] text-gh-muted">% of leftover</span>
                <div className="flex min-h-11 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={pot.percentage}
                    onChange={(e) => update(i, 'percentage')(Number(e.target.value))}
                    className="gh-num w-full min-w-0 bg-transparent text-gh-ink outline-none"
                  />
                  <span className="gh-num text-gh-muted">%</span>
                </div>
              </label>
              <NumberField
                id={`pot-start-${i}`}
                label="Current balance"
                value={pot.startingBalance}
                onChange={update(i, 'startingBalance')}
              />
              <NumberField
                id={`pot-target-${i}`}
                label="Target amount (optional)"
                value={pot.target}
                onChange={update(i, 'target')}
              />
              <label className="block">
                <span className="mb-1.5 block text-[13px] text-gh-muted">Target date (optional)</span>
                <input
                  type="date"
                  value={pot.targetDate}
                  onChange={(e) => update(i, 'targetDate')(e.target.value)}
                  className={`${inputClass} gh-num`}
                />
              </label>
            </div>
          </div>
        ))}
      </div>

      <SmallButton tone="accent" onClick={() => setPots((prev) => [...prev, emptyPot()])} className="mt-4 min-h-10">
        + Add a pot
      </SmallButton>

      <div className="mt-4 flex items-center justify-between border-t border-gh-line pt-4 text-sm">
        <span className="text-gh-muted">Total percentage</span>
        <span className={`gh-num font-semibold ${totalPct === 100 ? 'text-gh-green' : 'text-gh-amber'}`}>
          {totalPct}%
        </span>
      </div>
    </Card>
  )
}

function CategoriesStep({ categories, setCategories }) {
  const [newCategory, setNewCategory] = useState('')

  const add = () => {
    if (!newCategory.trim()) return
    setCategories((prev) => [...prev, newCategory.trim()])
    setNewCategory('')
  }

  return (
    <Card title="Your spending categories">
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
        Pick the categories you want to track weekly spending against. We've suggested some common ones. Edit,
        remove, or add your own.
      </p>
      <ul className="mb-4 flex flex-col divide-y divide-gh-divider">
        {categories.map((cat, i) => (
          <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
            <input
              type="text"
              value={cat}
              onChange={(e) => setCategories((prev) => prev.map((c, idx) => (idx === i ? e.target.value : c)))}
              aria-label={`Category ${i + 1}`}
              className={`${inputClass} flex-1`}
            />
            <button
              type="button"
              onClick={() => setCategories((prev) => prev.filter((_, idx) => idx !== i))}
              className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
          placeholder="e.g. Gifts"
          aria-label="New category"
          className={`${inputClass} flex-1`}
        />
        <MainButton onClick={add} className="min-h-11">
          Add
        </MainButton>
      </div>
    </Card>
  )
}

function FixedCostsStep({ fixedCosts, setFixedCosts }) {
  const [newName, setNewName] = useState('')
  const [newAmount, setNewAmount] = useState('')

  const add = () => {
    if (!newName.trim()) return
    setFixedCosts((prev) => [...prev, { name: newName.trim(), amount: Number(newAmount) || 0 }])
    setNewName('')
    setNewAmount('')
  }

  const total = fixedCosts.reduce((t, c) => t + (Number(c.amount) || 0), 0)

  return (
    <Card title="Your fixed monthly costs">
      <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">
        Recurring costs like rent, subscriptions, or council tax. The same total applies every month until you
        change something later.
      </p>
      {fixedCosts.length > 0 && (
        <ul className="mb-4 flex flex-col divide-y divide-gh-divider">
          {fixedCosts.map((cost, i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="text-gh-soft">{cost.name}</span>
              <div className="flex items-center gap-3">
                <span className="gh-num font-semibold text-gh-ink">{formatGBP(cost.amount)}</span>
                <button
                  type="button"
                  onClick={() => setFixedCosts((prev) => prev.filter((_, idx) => idx !== i))}
                  className="min-h-11 cursor-pointer rounded-lg px-3 text-[13px] font-semibold text-gh-red/85 transition-colors duration-150 hover:bg-gh-red/10 hover:text-gh-red"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="e.g. Rent"
          aria-label="New fixed cost"
          className={`${inputClass} sm:flex-1`}
        />
        <div className="flex items-center gap-2">
          <div className="flex min-h-11 w-32 shrink-0 items-center rounded-lg border border-gh-edge bg-gh-field px-3 text-sm transition-colors duration-150 focus-within:border-gh-accent">
            <span className="gh-num text-gh-muted">£</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder="0"
              aria-label="New fixed cost amount"
              className="gh-num w-full min-w-0 bg-transparent px-1 text-gh-ink outline-none"
            />
          </div>
          <MainButton onClick={add} className="min-h-11 flex-1 sm:flex-none">
            Add
          </MainButton>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-gh-line pt-4 text-sm">
        <span className="text-gh-muted">Total fixed costs</span>
        <span className="gh-num font-semibold text-gh-ink">{formatGBP(total)}</span>
      </div>
    </Card>
  )
}

const STEPS = ['pots', 'categories', 'fixedCosts', 'review']

export default function OnboardingPage() {
  const { user, markOnboarded } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [pots, setPots] = useState([emptyPot()])
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES)
  const [fixedCosts, setFixedCosts] = useState([])
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const potsTotal = pots.reduce((t, p) => t + (Number(p.percentage) || 0), 0)
  const potsValid = pots.length > 0 && pots.every((p) => p.name.trim()) && potsTotal === 100
  const categoriesValid = categories.length > 0 && categories.every((c) => c.trim())

  const canGoNext = step === 0 ? potsValid : step === 1 ? categoriesValid : true

  const handleFinish = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const { error: potsError } = await supabase.from('savings_pots').insert(
        pots.map((p, i) => ({
          user_id: user.id,
          name: p.name.trim(),
          percentage: (Number(p.percentage) || 0) / 100,
          starting_balance: Number(p.startingBalance) || 0,
          target: p.target === '' ? null : Number(p.target),
          target_date: p.targetDate || null,
          sort_order: i,
        })),
      )
      if (potsError) throw new Error(potsError.message)

      const { error: catError } = await supabase.from('spending_categories').insert(
        categories.map((name, i) => ({ user_id: user.id, name: name.trim(), sort_order: i })),
      )
      if (catError) throw new Error(catError.message)

      if (fixedCosts.length > 0) {
        const { error: fixedError } = await supabase.from('fixed_costs').insert(
          fixedCosts.map((c) => ({ user_id: user.id, name: c.name, amount: c.amount })),
        )
        if (fixedError) throw new Error(fixedError.message)
      }

      await markOnboarded()
      navigate('/')
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 px-4 pt-10 pb-16 sm:px-6">
      <header>
        <h1 className="gh-display text-[34px] leading-tight font-semibold tracking-[-0.02em]">Welcome, {user?.name}</h1>
        <p className="mt-1.5 text-gh-muted">
          Let's set up your dashboard. Step {step + 1} of {STEPS.length}.
        </p>
        <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
          {STEPS.map((s, i) => (
            <li key={s} className={`h-1 rounded-full ${i <= step ? 'bg-gh-accent' : 'bg-gh-line'}`} />
          ))}
        </ol>
      </header>

      {step === 0 && <PotsStep pots={pots} setPots={setPots} />}
      {step === 1 && <CategoriesStep categories={categories} setCategories={setCategories} />}
      {step === 2 && <FixedCostsStep fixedCosts={fixedCosts} setFixedCosts={setFixedCosts} />}
      {step === 3 && (
        <Card title="Review">
          <p className="-mt-2.5 mb-4 max-w-[70ch] text-[13px] text-gh-muted">This is what we'll create.</p>
          <div className="mb-4">
            <h3 className="mb-2 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">
              Pots <span className="gh-num">({potsTotal}%)</span>
            </h3>
            <ul className="text-sm text-gh-soft">
              {pots.map((p, i) => (
                <li key={i}>
                  {p.name}: {p.percentage}%, {formatGBP(Number(p.startingBalance) || 0)} so far
                </li>
              ))}
            </ul>
          </div>
          <div className="mb-4">
            <h3 className="mb-2 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">Categories</h3>
            <p className="text-sm text-gh-soft">{categories.join(', ')}</p>
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-[0.08em] text-gh-muted uppercase">Fixed costs</h3>
            {fixedCosts.length === 0 ? (
              <p className="text-[13px] text-gh-faint">None added.</p>
            ) : (
              <ul className="text-sm text-gh-soft">
                {fixedCosts.map((c, i) => (
                  <li key={i}>{c.name}: {formatGBP(c.amount)}</li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      )}

      {error && <p className="text-[13px] text-gh-red">{error}</p>}

      <div className="flex items-center justify-between">
        <GhostButton onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} className="min-h-11">
          Back
        </GhostButton>

        {step < STEPS.length - 1 ? (
          <MainButton onClick={() => setStep((s) => s + 1)} disabled={!canGoNext} className="min-h-11 px-5">
            Next
          </MainButton>
        ) : (
          <MainButton onClick={handleFinish} disabled={submitting} className="min-h-11 px-5">
            {submitting ? 'Setting up…' : 'Finish setup'}
          </MainButton>
        )}
      </div>
    </div>
  )
}
