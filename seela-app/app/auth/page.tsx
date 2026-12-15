'use client'
import { track } from '@/lib/track'

import { Suspense, useState, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Logo from '@/components/Logo'
import { createClient } from '@/lib/supabase/client'
import { authCallbackUrlWithNext, authErrorMessage, authErrorText, FORGOT_PASSWORD_PATH, safeNext } from '@/lib/auth-redirect'
import { loadAccount, onboardingDone } from '@/lib/account'

type Mode = 'login' | 'signup'

// useSearchParams exige une frontière Suspense pour que la page reste pré-rendue
export default function AuthPage() {
  return (
    <Suspense>
      <AuthForm />
    </Suspense>
  )
}

function AuthForm() {
  const router = useRouter()
  const supabase = useRef(createClient()).current
  // Retour d'un lien de confirmation expiré ou ouvert ailleurs (app/auth/callback)
  const params = useSearchParams()
  const callbackError = authErrorMessage(params.get('error'))
  // Lien d'invitation d'un partenaire : retour au lien après connexion, email invité pré-rempli
  const next = safeNext(params.get('next'))

  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'login')
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState<null | 'password' | 'lien' | 'google'>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  function switchMode(m: Mode) {
    setMode(m)
    setError(null)
    setMessage(null)
    setConfirmPassword('')
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setMessage(null)

    if (mode === 'signup' && password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.')
      return
    }

    setLoading('password')
    try {
      if (mode === 'login') {
        const { data: loginData, error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
        if (loginData.user) {
          router.push(next ?? (onboardingDone(await loadAccount(supabase, loginData.user.id)) ? '/app/dashboard' : '/app/onboarding'))
          router.refresh()
        }
      } else {
        // Le lien de confirmation revient sur ce site (et non sur l'adresse réglée dans Supabase, qui peut être périmée)
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: authCallbackUrlWithNext(window.location.origin, next) } })
        if (error) throw error
        track('inscription')

        if (data.session) {
          router.push(next ?? '/app/onboarding')
          router.refresh()
        } else {
          setMessage('Vérifiez votre email pour confirmer votre compte.')
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? authErrorText(err.message) : 'Une erreur est survenue')
    } finally {
      setLoading(null)
    }
  }

  // Connexion sans mot de passe : un lien par email, qui crée le compte s'il n'existe pas encore
  async function sendMagicLink() {
    setError(null)
    setMessage(null)
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      setError('Saisissez votre email pour recevoir un lien de connexion.')
      return
    }
    setLoading('lien')
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: authCallbackUrlWithNext(window.location.origin, next, 'lien') },
      })
      if (error) throw error
      track('lien_connexion')
      setMessage(`Un lien de connexion a été envoyé à ${email}. Ouvrez-le pour accéder à votre espace.`)
    } catch (err: unknown) {
      setError(err instanceof Error ? authErrorText(err.message) : 'Une erreur est survenue')
    } finally {
      setLoading(null)
    }
  }

  // Google : départ vers Google, retour sur /auth/callback (même parcours que les liens par email)
  async function signInWithGoogle() {
    setError(null)
    setMessage(null)
    setLoading('google')
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: authCallbackUrlWithNext(window.location.origin, next, 'google') },
    })
    if (error) {
      setError(authErrorText(error.message))
      setLoading(null)
    } else {
      track('connexion_google')
    }
  }

  const inputClass = "ev-input"

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--paper)' }}>
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          <Link href="/"><Logo /></Link>
        </div>

        {/* Mode toggle */}
        <div className="flex p-1 mb-6" style={{ background: 'var(--raised)', borderRadius: 'var(--radius)' }}>
          {(['login', 'signup'] as const).map((m) => (
            <button
              key={m}
              onClick={() => switchMode(m)}
              className="flex-1 py-2 text-sm font-medium transition-colors"
              style={{
                background: mode === m ? 'var(--surface)' : 'transparent',
                color: mode === m ? 'var(--ink)' : 'var(--ink-3)',
                border: `1px solid ${mode === m ? 'var(--line)' : 'transparent'}`,
                borderRadius: 'var(--radius-sm)',
              }}
            >
              {m === 'login' ? 'Se connecter' : 'Créer un compte'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={signInWithGoogle}
          disabled={loading !== null}
          className="ev-btn ev-btn--ghost ev-btn--full ev-btn--lg"
        >
          <GoogleMark />
          {loading === 'google' ? 'Redirection…' : 'Continuer avec Google'}
        </button>

        <div className="flex items-center gap-3 my-5" aria-hidden="true">
          <span className="h-px flex-1" style={{ background: 'var(--line)' }} />
          <span className="text-xs" style={{ color: 'var(--ink-3)' }}>ou avec votre email</span>
          <span className="h-px flex-1" style={{ background: 'var(--line)' }} />
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div>
            <label className="ev-label">
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="vous@entreprise.com"
              className={inputClass}
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-3">
              <label className="ev-label">
                Mot de passe
              </label>
              {mode === 'login' && (
                <Link
                  href={email ? `${FORGOT_PASSWORD_PATH}?email=${encodeURIComponent(email)}` : FORGOT_PASSWORD_PATH}
                  className="text-xs font-medium underline"
                  style={{ color: 'var(--ink-2)' }}
                >
                  Mot de passe oublié ?
                </Link>
              )}
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              minLength={6}
              className={inputClass}
            />
          </div>

          {mode === 'signup' && (
            <div>
              <label className="ev-label">
                Confirmer le mot de passe
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder="••••••••"
                minLength={6}
                className={inputClass}
              />
            </div>
          )}

          {callbackError && !error && !message && (
            <div role="alert" className="ev-alert ev-alert--warning">
              {callbackError}
            </div>
          )}
          {error && (
            <div role="alert" className="ev-alert ev-alert--danger">
              {error}
            </div>
          )}
          {message && (
            <div role="status" className="ev-alert ev-alert--ok">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={loading !== null}
            className="ev-btn ev-btn--primary ev-btn--full ev-btn--lg mt-1"
          >
            {loading === 'password' ? 'Chargement…' : mode === 'login' ? 'Se connecter' : 'Créer mon compte'}
          </button>
        </form>

        <button
          type="button"
          onClick={sendMagicLink}
          disabled={loading !== null}
          className="ev-btn ev-btn--ghost ev-btn--full mt-3"
        >
          {loading === 'lien' ? 'Envoi…' : 'Recevoir un lien de connexion par email'}
        </button>
        <p className="mt-2 text-xs text-center" style={{ color: 'var(--ink-3)' }}>
          Sans mot de passe : le lien vous connecte, ou crée votre compte.
        </p>
      </div>
    </div>
  )
}

// Logo « G » de Google, exigé par sa charte sur les boutons de connexion
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
