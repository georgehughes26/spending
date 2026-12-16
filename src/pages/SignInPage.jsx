import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import Wordmark from '../components/Wordmark'
import { inputClass, MainButton } from '../components/health/parts'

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
    <div className="flex min-h-svh items-center justify-center px-5">
      <div className="w-full max-w-sm">
        <Wordmark className="justify-center text-[28px]" />
        <p className="mt-1 text-center text-[13px] text-gh-muted">Smart Spending Management</p>
        <p className="mb-7 text-center text-[13px] text-gh-faint">Sign in to your account</p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-2xl border border-gh-line bg-gh-panel p-6">
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-gh-muted">Email</span>
            <input type="email" name="email" autoComplete="username" autoCapitalize="none" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] text-gh-muted">Password</span>
            <input type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          </label>

          {(error ?? loadError) && <p role="alert" className="text-[13px] text-gh-red">{error ?? loadError}</p>}

          <MainButton type="submit" disabled={submitting || !email.trim() || !password} className="mt-1 min-h-11">
            {submitting ? 'Please wait…' : 'Sign in'}
          </MainButton>
        </form>
      </div>
    </div>
  )
}
