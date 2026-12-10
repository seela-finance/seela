'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { track } from '@/lib/track'

/** Choisit l'offre (même route que la fiche : une seule offre par dossier, statuts vérifiés côté serveur), puis ouvre son suivi. */
export default function ChooseOfferButton({ offerId, requestId, className = 'ev-btn ev-btn--primary ev-btn--lg' }: { offerId: string; requestId: string; className?: string }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function choose() {
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/offers/${offerId}/confirm`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Choix impossible, réessayez.')
      track('offre_choisie')
      router.push(`/app/offres/${requestId}/${offerId}`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Choix impossible, réessayez.')
      setLoading(false)
    }
  }

  return (
    <>
      <button type="button" onClick={choose} disabled={loading} className={className}>
        {loading ? 'Envoi…' : 'Choisir cette offre'}
      </button>
      {error && <p role="alert" className="ev-alert ev-alert--danger w-full">{error}</p>}
    </>
  )
}
