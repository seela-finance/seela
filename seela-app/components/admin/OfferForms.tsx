'use client'

import { useActionState, useState } from 'react'
import { addManualOfferAction, counterOfferAction, offerPresentationAction, type ActionState } from '@/app/admin/dossiers/[id]/actions'

const DURATIONS = [12, 24, 36, 48, 60, 72, 84]

function Feedback({ state }: { state: ActionState }) {
  if (!state) return null
  return <p role="status" className={state.ok ? 'ev-alert ev-alert--ok' : 'ev-alert ev-alert--danger'}>{state.message}</p>
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="ev-label">{label}</span>
      {children}
      {hint && <span className="block text-xs mt-1" style={{ color: 'var(--ink-3)' }}>{hint}</span>}
    </label>
  )
}

function DurationSelect({ defaultValue }: { defaultValue: number }) {
  return (
    <select name="durationMonths" defaultValue={defaultValue} className="ev-input">
      {DURATIONS.map(d => <option key={d} value={d}>{d} mois</option>)}
    </select>
  )
}

type TermsDefaults = { firstRentAmount?: number | null; endOfContract?: string | null; purchaseOptionPct?: number | null; rentCovers?: string | null; instantResponse?: boolean }

/** Conditions de loyer montrées au client pour comparer les offres (le taux n'est jamais affiché). */
function TermsFields({ defaults = {} }: { defaults?: TermsDefaults }) {
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Premier loyer majoré HT (€)" hint="Vide si identique aux suivants.">
          <input name="firstRentAmount" inputMode="decimal" defaultValue={defaults.firstRentAmount ?? ''} className="ev-input" />
        </Field>
        <Field label="Fin de contrat">
          <select name="endOfContract" defaultValue={defaults.endOfContract ?? ''} className="ev-input">
            <option value="">Non précisée</option>
            <option value="option_achat">Option d’achat</option>
            <option value="restitution">Restitution du matériel</option>
            <option value="restitution_ou_rachat">Restitution ou rachat</option>
          </select>
        </Field>
        <Field label="Option d’achat ou rachat (% du financé)" hint="Facultatif.">
          <input name="purchaseOptionPct" inputMode="decimal" defaultValue={defaults.purchaseOptionPct ?? ''} className="ev-input" />
        </Field>
        <Field label="Ce que couvre le loyer" hint="Par défaut : matériel seul.">
          <input name="rentCovers" maxLength={160} defaultValue={defaults.rentCovers ?? ''} className="ev-input" placeholder="Matériel seul" />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--ink)' }}>
        <input type="checkbox" name="instantResponse" defaultChecked={!!defaults.instantResponse} />
        Réponse instantanée : le financeur a déjà donné son accord
      </label>
    </>
  )
}

/** Offre hors matching : leaser de la liste ou nom libre. Le client est prévenu par email. */
export function AddOfferForm({ requestId, leaserNames, defaultDuration }: { requestId: string; leaserNames: string[]; defaultDuration: number }) {
  const [open, setOpen] = useState(false)
  // Le formulaire se referme après un succès : le message de confirmation prend sa place
  const [state, submit, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await addManualOfferAction(prev, form)
    if (result?.ok) setOpen(false)
    return result
  }, null)

  if (!open) {
    return (
      <div className="px-4 py-4">
        {state?.ok && <div className="mb-3"><Feedback state={state} /></div>}
        <button type="button" onClick={() => setOpen(true)} className="ev-btn ev-btn--ghost ev-btn--sm">Ajouter une offre</button>
      </div>
    )
  }

  return (
    <form
      action={submit}
      onSubmit={e => { if (!window.confirm('Ajouter cette offre ? Le client la verra et recevra un email.')) e.preventDefault() }}
      className="px-4 py-4 space-y-4"
    >
      <input type="hidden" name="requestId" value={requestId} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Financeur" hint="Choisissez dans la liste ou saisissez un nom.">
          <input name="leaserName" list="admin-leasers" required maxLength={120} className="ev-input" />
          <datalist id="admin-leasers">
            {leaserNames.map(n => <option key={n} value={n} />)}
          </datalist>
        </Field>
        <Field label="Loyer HT (€)">
          <input name="monthlyPayment" inputMode="decimal" required className="ev-input" placeholder="410" />
        </Field>
        <Field label="Durée">
          <DurationSelect defaultValue={defaultDuration} />
        </Field>
        <Field label="Périodicité">
          <select name="periodicite" defaultValue="mensuelle" className="ev-input">
            <option value="mensuelle">Mensuelle</option>
            <option value="trimestrielle">Trimestrielle</option>
            <option value="annuelle">Annuelle</option>
          </select>
        </Field>
        <Field label="Taux nominal (%)" hint="Facultatif.">
          <input name="rate" inputMode="decimal" className="ev-input" />
        </Field>
        <Field label="Frais de dossier (€)" hint="Facultatif.">
          <input name="fraisDossier" inputMode="decimal" className="ev-input" />
        </Field>
        <Field label="Dépôt de garantie (€)" hint="Facultatif.">
          <input name="depotGarantie" inputMode="decimal" className="ev-input" />
        </Field>
      </div>
      <TermsFields />
      <Field label="Conditions particulières" hint="Visibles par le client sur l’offre.">
        <textarea name="conditions" rows={2} maxLength={2000} className="ev-input" />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">{pending ? 'En cours…' : 'Ajouter l’offre'}</button>
        <button type="button" onClick={() => setOpen(false)} className="ev-btn ev-btn--ghost ev-btn--sm">Annuler</button>
      </div>
      {state && !state.ok && <Feedback state={state} />}
    </form>
  )
}

export type CounterOfferTarget = { id: string; label: string; durationMonths: number | null }

/** Nouvelles conditions sur une offre existante ; l'ancien loyer reste affiché barré au client. */
export function CounterOfferForm({ requestId, offers, waiting = false }: { requestId: string; offers: CounterOfferTarget[]; waiting?: boolean }) {
  const [open, setOpen] = useState(false)
  const [state, submit, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await counterOfferAction(prev, form)
    if (result?.ok) setOpen(false)
    return result
  }, null)
  const [offerId, setOfferId] = useState(offers[0]?.id ?? '')
  const target = offers.find(o => o.id === offerId) ?? offers[0]

  // Une contre-proposition attend la réponse du client : plus d'autre possible d'ici là
  if (offers.length === 0) {
    return (
      <div className="px-4 py-4">
        {state?.ok
          ? <Feedback state={state} />
          : waiting && <p className="text-sm" style={{ color: 'var(--ink-3)' }}>Contre-proposition en attente de la réponse du client.</p>}
      </div>
    )
  }

  if (!open) {
    return (
      <div className="px-4 py-4">
        {state?.ok && <div className="mb-3"><Feedback state={state} /></div>}
        <button type="button" onClick={() => setOpen(true)} className="ev-btn ev-btn--ghost ev-btn--sm">Contre-proposition</button>
      </div>
    )
  }

  return (
    <form
      action={submit}
      onSubmit={e => { if (!window.confirm('Envoyer cette contre-proposition au client ? Il recevra un email.')) e.preventDefault() }}
      className="px-4 py-4 space-y-4"
    >
      <input type="hidden" name="requestId" value={requestId} />
      <Field label="Offre concernée">
        <select name="offerId" value={offerId} onChange={e => setOfferId(e.target.value)} className="ev-input">
          {offers.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label="Nouveau loyer HT (€)">
          <input name="monthlyPayment" inputMode="decimal" required className="ev-input" />
        </Field>
        <Field label="Durée">
          <DurationSelect key={target?.id} defaultValue={target?.durationMonths ?? 36} />
        </Field>
        <Field label="Taux nominal (%)" hint="Facultatif.">
          <input name="rate" inputMode="decimal" className="ev-input" />
        </Field>
      </div>
      <Field label="Conditions particulières" hint="Remplacent celles de l’offre.">
        <textarea name="conditions" rows={2} maxLength={2000} className="ev-input" />
      </Field>
      <Field label="Message au client" hint="Affiché sur son espace et dans l’email.">
        <textarea name="clientMessage" rows={3} maxLength={2000} className="ev-input" />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">{pending ? 'En cours…' : 'Envoyer la contre-proposition'}</button>
        <button type="button" onClick={() => setOpen(false)} className="ev-btn ev-btn--ghost ev-btn--sm">Annuler</button>
      </div>
      {state && !state.ok && <Feedback state={state} />}
    </form>
  )
}

export type PresentationTarget = TermsDefaults & { id: string; label: string; recommended: boolean; recommendationReasons: string | null }

/** Conditions de loyer et recommandation de l'équipe, offre par offre. Aucun email : le client voit l'offre à jour. */
export function OfferPresentationForm({ requestId, offers }: { requestId: string; offers: PresentationTarget[] }) {
  const [open, setOpen] = useState(false)
  const [state, submit, pending] = useActionState(async (prev: ActionState, form: FormData) => {
    const result = await offerPresentationAction(prev, form)
    if (result?.ok) setOpen(false)
    return result
  }, null)
  const [offerId, setOfferId] = useState(offers.find(o => o.recommended)?.id ?? offers[0]?.id ?? '')
  const target = offers.find(o => o.id === offerId) ?? offers[0]
  const [recommended, setRecommended] = useState(!!target?.recommended)

  if (!open) {
    return (
      <div className="px-4 py-4">
        {state?.ok && <div className="mb-3"><Feedback state={state} /></div>}
        <button type="button" onClick={() => setOpen(true)} className="ev-btn ev-btn--ghost ev-btn--sm">Présenter une offre au client</button>
      </div>
    )
  }

  return (
    <form action={submit} className="px-4 py-4 space-y-4">
      <input type="hidden" name="requestId" value={requestId} />
      <Field label="Offre">
        <select
          name="offerId"
          value={offerId}
          onChange={e => { setOfferId(e.target.value); setRecommended(!!offers.find(o => o.id === e.target.value)?.recommended) }}
          className="ev-input"
        >
          {offers.map(o => <option key={o.id} value={o.id}>{o.label}{o.recommended ? ' · recommandée' : ''}</option>)}
        </select>
      </Field>
      {/* key : les valeurs par défaut suivent l'offre choisie */}
      <div key={target?.id} className="space-y-4">
        <TermsFields defaults={target} />
        <label className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--ink)' }}>
          <input type="checkbox" name="recommended" checked={recommended} onChange={e => setRecommended(e.target.checked)} />
          Recommander cette offre au client (retire la recommandation des autres offres)
        </label>
        {recommended && (
          <Field label="Pourquoi celle-ci" hint="Une raison par ligne, trois au plus. Affichées au client.">
            <textarea name="recommendationReasons" rows={3} maxLength={600} defaultValue={target?.recommendationReasons ?? ''} className="ev-input" />
          </Field>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">{pending ? 'En cours…' : 'Enregistrer'}</button>
        <button type="button" onClick={() => setOpen(false)} className="ev-btn ev-btn--ghost ev-btn--sm">Annuler</button>
      </div>
      {state && !state.ok && <Feedback state={state} />}
    </form>
  )
}
