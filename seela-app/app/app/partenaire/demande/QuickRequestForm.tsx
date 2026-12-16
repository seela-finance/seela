'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import ClientCompanyPicker, { type PickedCompany } from '@/components/ClientCompanyPicker'
import { FALLBACK_DURATIONS as QUICK_DURATIONS } from '@/lib/estimates'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function QuickRequestForm({ partnerSiren }: { partnerSiren: string | null }) {
  const router = useRouter()
  const [company, setCompany] = useState<PickedCompany | null>(null)
  const [email, setEmail] = useState('')
  const [amountText, setAmountText] = useState('')
  const [duration, setDuration] = useState<number>(36)
  const [assetLabel, setAssetLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const amount = Number(amountText.replace(/[\s  €]/g, '').replace(',', '.'))
  const amountOk = Number.isFinite(amount) && amount >= 1000 && amount <= 10_000_000
  const ready = !!company && EMAIL.test(email.trim()) && amountOk && assetLabel.trim().length > 1

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || pending) return
    setPending(true)
    setError(null)
    try {
      const res = await fetch('/api/partner/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client: { siren: company!.siren, email }, amount, durationMonths: duration, assetLabel, notes }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? `Envoi impossible (${res.status})`)
      router.push(`/app/partenaire?envoye=${data.requestId}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible, réessayez.')
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="ev-card p-4 flex flex-col gap-3">
        <p className="ev-kicker">Votre client</p>
        <div>
          <label className="ev-label" htmlFor="client-company">Société cliente (nom ou SIREN)</label>
          <ClientCompanyPicker value={company} onChange={setCompany} excludeSiren={partnerSiren} />
        </div>
        <div>
          <label className="ev-label" htmlFor="client-email">Email de votre interlocuteur</label>
          <input id="client-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="dirigeant@client.fr" className="ev-input" />
          <p className="text-xs mt-1.5" style={{ color: 'var(--ink-3)' }}>Rien ne lui est envoyé avant que notre équipe ait vérifié le dossier.</p>
        </div>
      </div>

      <div className="ev-card p-4 flex flex-col gap-3">
        <p className="ev-kicker">Le financement</p>
        <div>
          <label className="ev-label" htmlFor="asset">Matériel</label>
          <input id="asset" value={assetLabel} onChange={e => setAssetLabel(e.target.value)} placeholder="Four mixte et cellule de refroidissement" className="ev-input" maxLength={200} />
        </div>
        <div>
          <label className="ev-label" htmlFor="amount">Montant financé (€ HT)</label>
          <input id="amount" inputMode="decimal" value={amountText} onChange={e => setAmountText(e.target.value)} placeholder="25 000" className="ev-input ev-mono" />
        </div>
        <div>
          <span className="ev-label">Durée</span>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Durée">
            {QUICK_DURATIONS.map(d => (
              <button key={d} type="button" role="radio" aria-checked={duration === d} onClick={() => setDuration(d)}
                className={duration === d ? 'ev-btn ev-btn--primary ev-btn--sm' : 'ev-btn ev-btn--ghost ev-btn--sm'}>
                {d} mois
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="ev-label" htmlFor="notes">Remarques (facultatif)</label>
          <textarea id="notes" value={notes} onChange={e => setNotes(e.target.value)} rows={3} className="ev-input" maxLength={1000} placeholder="Matériel d’occasion, livraison prévue en mars…" />
        </div>
      </div>

      {error && <p role="alert" className="ev-alert ev-alert--danger text-sm">{error}</p>}
      <button type="submit" disabled={!ready || pending} className="ev-btn ev-btn--primary ev-btn--full">
        {pending ? 'Envoi…' : 'Envoyer la demande à everlease'}
      </button>
    </form>
  )
}
