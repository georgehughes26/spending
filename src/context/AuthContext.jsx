import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const AuthContext = createContext(null)
const USER_COLUMNS = 'id, name, onboarded, resale_access, running_access'

// The database only ever returns the row belonging to whoever is signed in,
// so there's nothing to filter by here.
async function loadAccount() {
  const { data, error } = await supabase.from('users').select(USER_COLUMNS).maybeSingle()
  if (error) throw new Error(`Couldn't load your account: ${error.message}`)
  if (!data) throw new Error("This login isn't linked to an account.")
  return data
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)

  useEffect(() => {
    // Left over from the old PIN sign-in.
    localStorage.removeItem('fcc_user_id')
    localStorage.removeItem('george_theme')

    let current = true
    const start = async () => {
      try {
        const { data } = await supabase.auth.getSession()
        if (data.session) {
          const account = await loadAccount()
          if (current) setUser(account)
        }
      } catch (err) {
        if (current) setLoadError(err.message)
      } finally {
        if (current) setLoading(false)
      }
    }
    start()

    // Signed out here, in another tab, or because the login was removed.
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setUser(null)
    })
    return () => {
      current = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email, password) => {
    setLoadError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      throw new Error(error.code === 'invalid_credentials' ? 'Wrong email or password.' : error.message)
    }
    try {
      const account = await loadAccount()
      setUser(account)
      return account
    } catch (err) {
      await supabase.auth.signOut({ scope: 'local' })
      throw err
    }
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' })
    setUser(null)
  }, [])

  // Also signs out every other device, in case one of them isn't yours.
  const changePassword = useCallback(async (current, next) => {
    const { data } = await supabase.auth.getUser()
    const { error: checkError } = await supabase.auth.signInWithPassword({ email: data.user.email, password: current })
    if (checkError) throw new Error(checkError.code === 'invalid_credentials' ? "That isn't your current password." : checkError.message)
    const { error } = await supabase.auth.updateUser({ password: next })
    if (error) throw new Error(error.message)
    await supabase.auth.signOut({ scope: 'others' })
  }, [])

  const markOnboarded = useCallback(async () => {
    if (!user) return
    const { error } = await supabase.from('users').update({ onboarded: true }).eq('id', user.id)
    if (error) throw new Error(error.message)
    setUser((prev) => ({ ...prev, onboarded: true }))
  }, [user])

  return (
    <AuthContext.Provider value={{ user, loading, loadError, signIn, signOut, changePassword, markOnboarded }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
