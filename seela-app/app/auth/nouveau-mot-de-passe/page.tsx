'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Logo from '@/components/Logo'
import { createClient } from '@/lib/supabase/client'
import { FORGOT_PASSWORD_PATH } from '@/lib/auth-redirect'

// Ouverte par le lien de l'email « mot de passe oublié » (via /auth/callback, qui a ouvert la session).
export default function NewPasswordPage() {
  const router = useRouter()
  const [supabase] = useState(() => createClient())

  const [sessionState, setSessionState] = useState<'checking' | 'ok' | 'missing'>('checking')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setSessionState(data.user ? 'ok' : 'missing'))
  }, [supabase])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.')
      return
    }
    setLoading(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      router.push('/app/dashboard')
      router.refresh()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue')
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--paper)' }}>
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          <Link href="/"><Logo /></Link>
        </div>

        <h1 className="ev-display text-2xl mb-2" style={{ color: 'var(--ink)' }}>Nouveau mot de passe</h1>

        {sessionState === 'missing' ? (
          <div className="flex flex-col gap-3 mt-4">
            <div role="alert" className="ev-alert ev-alert--warning">
              Ce lien n’est plus valable. Demandez un nouveau lien pour réinitialiser votre mot de passe.
            </div>
            <Link href={FORGOT_PASSWORD_PATH} className="ev-btn ev-btn--primary ev-btn--full">
              Demander un nouveau lien
            </Link>
          </div>
        ) : (
          <>
            <p className="text-sm mb-6" style={{ color: 'var(--ink-2)' }}>
              Choisissez le mot de passe que vous utiliserez pour vous connecter.
            </p>
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <div>
                <label className="ev-label" htmlFor="password">Nouveau mot de passe</label>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="••••••••"
                  className="ev-input"
                />
              </div>
              <div>
                <label className="ev-label" htmlFor="confirm-password">Confirmer le mot de passe</label>
                <input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="••••••••"
                  className="ev-input"
                />
              </div>

              {error && <div className="ev-alert ev-alert--danger">{error}</div>}

              <button
                type="submit"
                disabled={loading || sessionState !== 'ok'}
                className="ev-btn ev-btn--primary ev-btn--full ev-btn--lg mt-1"
              >
                {loading ? 'Enregistrement…' : 'Enregistrer et me connecter'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
