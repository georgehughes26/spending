import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { motion } from 'framer-motion'
import { tapScale } from '../components/motion'

const inputClass = 'min-h-11 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-zinc-100 outline-none focus:border-neon-green'

export default function SignInPage() {
  const { signIn, loadError } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const user = await signIn(email, password)
      navigate(user.onboarded ? '/' : '/onboarding')
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-center text-xl font-semibold text-neon-green">George</h1>
        <p className="text-center text-sm text-zinc-400">Smart Spending Management</p>
        <p className="mb-8 text-center text-sm text-zinc-400">Sign in to your account</p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-2xl border border-[var(--border-dark)] bg-[var(--surface-dark)] p-6">
          <label className="text-sm">
            <span className="mb-1 block text-zinc-400">Email</span>
            <input type="email" name="email" autoComplete="username" autoCapitalize="none" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          </label>

          <label className="text-sm">
            <span className="mb-1 block text-zinc-400">Password</span>
            <input type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          </label>

          {(error ?? loadError) && <p role="alert" className="text-sm text-neon-red">{error ?? loadError}</p>}

          <motion.button {...tapScale}
            type="submit"
            disabled={submitting || !email.trim() || !password}
            className="min-h-11 cursor-pointer rounded-lg bg-neon-green px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors duration-150 hover:bg-neon-green/85 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Please wait…' : 'Sign in'}
          </motion.button>
        </form>
      </div>
    </div>
  )
}
