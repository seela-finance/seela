'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Logo from '@/components/Logo'
import { createClient } from '@/lib/supabase/client'
import { passwordResetRedirectUrl, RESET_LINK_ERROR, RESET_LINK_ERROR_MESSAGE } from '@/lib/auth-redirect'

// useSearchParams exige une frontière Suspense pour que la page reste pré-rendue
export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotPasswordForm />
    </Suspense>
  )
}

function ForgotPasswordForm() {
  const [supabase] = useState(() => createClient())
  const params = useSearchParams()
  const linkError = params.get('error') === RESET_LINK_ERROR ? RESET_LINK_ERROR_MESSAGE : null

  const [email, setEmail] = useState(params.get('email') ?? '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      // Le lien revient sur ce site (et non sur l'adresse réglée dans Supabase, qui peut être périmée)
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: passwordResetRedirectUrl(window.location.origin),
      })
      if (error) throw error
      setSent(true)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: 'var(--paper)' }}>
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          <Link href="/"><Logo /></Link>
        </div>

        <h1 className="ev-display text-2xl mb-2" style={{ color: 'var(--ink)' }}>Mot de passe oublié</h1>
        <p className="text-sm mb-6" style={{ color: 'var(--ink-2)' }}>
          Indiquez l’email de votre compte : nous vous envoyons un lien pour choisir un nouveau mot de passe.
        </p>

        {sent ? (
          <div className="flex flex-col gap-3">
            <div role="status" className="ev-alert ev-alert--ok">
              Si un compte existe pour {email.trim()}, vous allez recevoir un email avec un lien. Ouvrez-le dans ce navigateur. Pensez à vérifier vos spams.
            </div>
            <button type="button" onClick={() => setSent(false)} className="ev-btn ev-btn--ghost ev-btn--full">
              Renvoyer un lien
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div>
              <label className="ev-label" htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="vous@entreprise.com"
                className="ev-input"
              />
            </div>

            {linkError && !error && (
              <div role="alert" className="ev-alert ev-alert--warning">{linkError}</div>
            )}
            {error && <div className="ev-alert ev-alert--danger">{error}</div>}

            <button type="submit" disabled={loading} className="ev-btn ev-btn--primary ev-btn--full ev-btn--lg mt-1">
              {loading ? 'Envoi…' : 'Recevoir le lien'}
            </button>
          </form>
        )}

        <p className="text-sm mt-6 text-center">
          <Link href="/auth" className="underline" style={{ color: 'var(--ink-2)' }}>Retour à la connexion</Link>
        </p>
      </div>
    </div>
  )
}
