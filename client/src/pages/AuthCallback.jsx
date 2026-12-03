import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { chooseRole, getSupabase } from '../supabase'
import { useAuth } from '../useAuth'
import './auth.css'

function readUrlError() {
  if (typeof window === 'undefined') return ''
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return query.get('error_description') || query.get('error_code') || query.get('error')
    || hash.get('error_description') || hash.get('error_code') || hash.get('error')
    || ''
}

function friendlyError(message) {
  const text = String(message || '')
  if (/code verifier|pkce/i.test(text)) {
    return 'This sign-in was started in a different browser or device, so it couldn’t be completed here. Please sign in again from this browser.'
  }
  if (/access_denied|user denied|cancelled|canceled/i.test(text)) {
    return 'Sign-in was cancelled. You can try again whenever you’re ready.'
  }
  if (/expired|invalid|not found|no session/i.test(text)) {
    return 'This sign-in link is invalid or has expired. Please sign in again.'
  }
  return text || 'We couldn’t finish signing you in. Please try again.'
}

function clearAuthParams() {
  try {
    const url = new URL(window.location.href)
    ;['code', 'error', 'error_code', 'error_description', 'sb_flow_id'].forEach(key => url.searchParams.delete(key))
    url.hash = ''
    window.history.replaceState(window.history.state, '', url.pathname + url.search)
  } catch {
    // Ignore history errors; the page still renders normally.
  }
}

export default function AuthCallback() {
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { setUser } = useAuth()
  const [urlError] = useState(readUrlError)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [needsRole, setNeedsRole] = useState(false)
  const [busyRole, setBusyRole] = useState('')
  const preferredRole = params.get('role') || sessionStorage.getItem('arilaya:oauth-role') || localStorage.getItem('arilaya:pending-role')
  const role = ['buyer', 'seller'].includes(preferredRole) ? preferredRole : null
  const retryTo = role ? `/login?role=${role}` : '/login'

  const complete = useCallback(async (supabase, nextRole) => {
    let { user } = await api('/api/auth/me')
    if (!user) throw new Error('Your account profile could not be loaded.')
    if (!user.role) {
      if (!nextRole) {
        setNeedsRole(true)
        setLoading(false)
        return
      }
      await chooseRole(nextRole)
      const profile = await api('/api/auth/me')
      user = profile.user
    }
    if (nextRole && user.role !== nextRole) {
      await supabase.auth.signOut()
      throw new Error(`This account is registered as a ${user.role}. Please choose ${user.role}.`)
    }
    setUser(user)
    if (user.role === 'admin') window.location.assign('/admin.html')
    else nav(user.role === 'seller' ? '/seller' : '/buyer', { replace: true })
  }, [nav, setUser])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        if (urlError) throw new Error(urlError)

        const supabase = await getSupabase()
        // initialize() finishes any redirect processing (including hash tokens)
        // and reports the real reason if the callback could not be completed.
        const { error: initError } = await supabase.auth.initialize()
        const { data } = await supabase.auth.getSession()
        if (!active) return
        if (!data.session) {
          throw new Error(initError?.message || 'This sign-in link is invalid or has expired. Please sign in again.')
        }

        await complete(supabase, role)
        sessionStorage.removeItem('arilaya:oauth-role')
        localStorage.removeItem('arilaya:pending-role')
        clearAuthParams()
      } catch (err) {
        if (active) {
          clearAuthParams()
          setError(friendlyError(err.message))
          setLoading(false)
        }
      }
    }
    run()
    return () => { active = false }
  }, [urlError, role, complete])

  const selectRole = async nextRole => {
    setBusyRole(nextRole)
    setError('')
    try {
      const supabase = await getSupabase()
      await chooseRole(nextRole)
      localStorage.removeItem('arilaya:pending-role')
      sessionStorage.removeItem('arilaya:oauth-role')
      await complete(supabase, nextRole)
    } catch (err) {
      setError(friendlyError(err.message))
    } finally {
      setBusyRole('')
    }
  }

  return (
    <main className="auth-callback" id="main-content" tabIndex={-1}>
      <section aria-labelledby="auth-callback-title">
        <span className="au-eyebrow">AriLaya</span>
        <h1 id="auth-callback-title">{needsRole ? 'Choose how you’ll use AriLaya' : loading ? 'Finishing sign-in…' : 'Sign-in problem'}</h1>
        {loading && <p role="status">Securely connecting your account.</p>}
        {needsRole && (
          <>
            <p>Choose your account type to continue. This cannot be changed from the dashboard.</p>
            <div className="auth-callback-actions">
              {['buyer', 'seller'].map(item => (
                <button type="button" key={item} disabled={Boolean(busyRole)} onClick={() => selectRole(item)}>
                  {busyRole === item ? 'Please wait…' : `I’m a ${item}`}
                </button>
              ))}
            </div>
          </>
        )}
        {error && <div className="au-err" role="alert">{error}</div>}
        {!loading && !needsRole && (
          <div className="auth-callback-actions">
            <Link to={retryTo}>Try signing in again</Link>
            <Link to="/">Back to home</Link>
          </div>
        )}
      </section>
    </main>
  )
}
