'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { autoSituations, EXTRA_PIECES, initialPieces, parseAmount, SITUATION_INFO, SITUATIONS, type Situation } from '@/lib/dossier'
import type { DealPrefill } from '@/lib/hubspot-deals'
import { isYoungCompany, latestLiasseYear, PIECE_INFO, type PieceKind } from '@/lib/pieces'
import {
  attachTeamPieceAction, createDossierAction, inviteClientAction, lookupCompanyAction, teamUploadUrlAction, type CompanyLookup,
} from '@/app/admin/dossier-actions'

const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`
// Pièces ajoutables d'un clic dans le formulaire (les autres depuis la fiche du dossier)
const QUICK: PieceKind[] = ['kbis', 'statuts', 'cv_dirigeant', 'plan_financement']

function Kicker({ children }: { children: React.ReactNode }) {
  return <p className="ev-kicker mb-3">{children}</p>
}

/** Formulaire « Nouveau dossier » : société, contact, besoin, devis, situations, pièces, responsable. */
export default function NewDossierForm({ team, me, prefill = null }: { team: { id: string; name: string }[]; me: string; prefill?: DealPrefill | null }) {
  const router = useRouter()
  const devisInput = useRef<HTMLInputElement>(null)
  const [siren, setSiren] = useState(prefill?.siren ?? '')
  const [company, setCompany] = useState<CompanyLookup | null>(null)
  const [looking, setLooking] = useState(Boolean(prefill?.siren))
  const [amount, setAmount] = useState(prefill?.amount != null ? String(prefill.amount) : '')
  const [devis, setDevis] = useState<File | null>(null)
  const [checked, setChecked] = useState<Situation[]>([])
  const [extras, setExtras] = useState<PieceKind[]>([])
  const [otherLabel, setOtherLabel] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const creationYear = company?.ok ? company.creationYear : null
  const auto = useMemo(() => autoSituations({ amount: parseAmount(amount), creationYear }), [amount, creationYear])
  const situations = useMemo(() => [...new Set([...auto, ...checked])], [auto, checked])

  // Ce que le client verra : la pièce nécessaire du profil, puis celles du dossier
  const preview = useMemo(() => {
    const profile = isYoungCompany({ creation_year: creationYear })
      ? { label: PIECE_INFO.previsionnel.label, why: 'Profil · nécessaire' }
      : { label: `${PIECE_INFO.liasse.label} ${latestLiasseYear()}`, why: 'Profil · nécessaire' }
    const pieces = initialPieces({ situations, extras: [...extras.map(kind => ({ kind, label: null, reason: null })), ...(otherLabel.trim() ? [{ kind: 'autre' as const, label: otherLabel.trim(), reason: null }] : [])] })
      .filter(p => !(p.kind === 'devis' && devis))
      .map(p => ({ label: p.label ?? PIECE_INFO[p.kind].label, why: p.source === 'equipe' ? 'Ajoutée par l’équipe' : p.kind === 'devis' ? 'Tout dossier' : situations.filter(s => SITUATION_INFO[s].pieces.includes(p.kind)).map(s => SITUATION_INFO[s].label).join(' · ') }))
    return [profile, ...pieces]
  }, [creationYear, situations, extras, otherLabel, devis])

  async function lookup() {
    const clean = siren.replace(/\s+/g, '')
    if (!/^\d{9}$/.test(clean)) { setCompany(null); return }
    setLooking(true)
    setCompany(await lookupCompanyAction(clean))
    setLooking(false)
  }

  // Affaire importée avec un SIREN : le registre se lit tout de suite
  useEffect(() => {
    if (!prefill?.siren) return
    let alive = true
    lookupCompanyAction(prefill.siren).then(found => { if (alive) { setCompany(found); setLooking(false) } })
    return () => { alive = false }
  }, [prefill?.siren])

  async function submit(form: HTMLFormElement, invite: boolean) {
    setError(null)
    if (devis) {
      if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(devis.type)) { setError('Devis : format non supporté (PDF, JPG ou PNG).'); return }
      if (devis.size > MAX_DOCUMENT_BYTES) { setError('Devis trop volumineux (20 Mo max).'); return }
    }
    const data = new FormData(form)
    data.delete('devis')
    for (const s of situations) if (!data.getAll('situations').includes(s)) data.append('situations', s)

    setBusy('Création du dossier…')
    const created = await createDossierAction(data)
    if (!created.ok) { setError(created.message); setBusy(null); return }
    const goTo = `/admin/dossiers/${created.requestId}`

    // Le devis reçu : déposé à la place du client et validé d'office
    if (devis && created.devisPieceId) {
      setBusy('Envoi du devis…')
      const upload = await teamUploadUrlAction({ requestId: created.requestId, requestPieceId: created.devisPieceId, fileName: devis.name, mimeType: devis.type, size: devis.size })
      const stored = upload.ok ? await createClient().storage.from('documents').uploadToSignedUrl(upload.path, upload.token, devis, { contentType: devis.type }) : null
      const attached = upload.ok && !stored?.error
        ? await attachTeamPieceAction({ requestId: created.requestId, requestPieceId: created.devisPieceId, path: upload.path, fileName: devis.name, mimeType: devis.type, size: devis.size })
        : null
      if (!attached?.ok) {
        // Dossier créé : on y va, le devis se redépose depuis la fiche
        router.push(`${goTo}?devis=echec`)
        return
      }
    }

    if (invite) {
      setBusy('Envoi de l’invitation…')
      const inviteForm = new FormData()
      inviteForm.set('requestId', created.requestId)
      await inviteClientAction(null, inviteForm)
    }
    router.push(goTo)
  }

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])

  return (
    <form
      onSubmit={e => { e.preventDefault(); submit(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'invite') }}
      className="ev-card divide-y divide-[var(--line)]"
    >
      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Société</Kicker>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="ev-label">SIREN</span>
            <input name="siren" required inputMode="numeric" className="ev-input ev-mono" value={siren} onChange={e => setSiren(e.target.value)} onBlur={() => lookup()} placeholder="123 456 789" />
          </label>
          {prefill ? (
            <div className="block">
              <span className="ev-label">Affaire HubSpot</span>
              <input type="hidden" name="hubspotDealId" value={prefill.dealId} />
              <p className="ev-input truncate" style={{ color: 'var(--ink-2)' }}>{prefill.dealName}</p>
            </div>
          ) : (
            <label className="block">
              <span className="ev-label">Affaire HubSpot (facultatif)</span>
              <input name="hubspotDealUrl" type="url" className="ev-input" placeholder="Lien de l’affaire, sinon elle est créée" />
            </label>
          )}
        </div>
        {looking && <p role="status" className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>Lecture du registre…</p>}
        {company && !looking && (
          company.ok ? (
            <div className="mt-3 rounded-[10px] px-3 py-2.5 text-sm" style={{ background: 'var(--paper)', color: 'var(--ink-2)' }} data-testid="registre">
              <p>{[company.name, company.legalForm, company.creationYear ? `créée en ${company.creationYear}` : null, company.city, company.director].filter(Boolean).join(' · ')}</p>
              {company.finances && (
                <p className="ev-mono text-xs mt-0.5" style={{ color: 'var(--ink-3)' }}>
                  Comptes publiés : {company.finances.year}{company.finances.revenue != null ? ` · CA ${eur(company.finances.revenue)}` : ''}{company.finances.netResult != null ? ` · résultat ${eur(company.finances.netResult)}` : ''}
                </p>
              )}
              {!company.active && <p className="text-xs mt-1" style={{ color: 'var(--danger)' }}>Société cessée au registre.</p>}
            </div>
          ) : <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>{company.message}</p>
        )}
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Contact invité</Kicker>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="ev-label">Prénom et nom</span><input name="contactName" className="ev-input" defaultValue={prefill?.contactName ?? ''} /></label>
          <label className="block"><span className="ev-label">Email</span><input name="email" type="email" required className="ev-input" defaultValue={prefill?.email ?? ''} /></label>
        </div>
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Besoin</Kicker>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <label className="block"><span className="ev-label">Matériel</span><input name="assetLabel" required className="ev-input" defaultValue={prefill?.assetLabel ?? ''} placeholder="Four mixte et chambre de pousse" /></label>
          <label className="block"><span className="ev-label">Montant HT</span><input name="amount" required inputMode="decimal" className="ev-input ev-mono" value={amount} onChange={e => setAmount(e.target.value)} placeholder="68 000" /></label>
          <label className="block">
            <span className="ev-label">Durée souhaitée</span>
            <select name="durationMonths" defaultValue={String(prefill?.durationMonths && [24, 36, 48, 60, 72, 84].includes(prefill.durationMonths) ? prefill.durationMonths : 60)} className="ev-input">
              {[24, 36, 48, 60, 72, 84].map(m => <option key={m} value={m}>{m} mois</option>)}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input ref={devisInput} name="devis" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label="Devis reçu" onChange={e => setDevis(e.target.files?.[0] ?? null)} />
          <button type="button" onClick={() => devisInput.current?.click()} className="ev-btn ev-btn--ghost ev-btn--sm">{devis ? 'Changer de devis' : 'Joindre le devis reçu'}</button>
          <span className="text-sm" style={{ color: devis ? 'var(--ink)' : 'var(--ink-3)' }}>{devis ? devis.name : 'Sans devis, il est demandé au client.'}</span>
        </div>
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Situation du dossier</Kicker>
        <div className="grid gap-1.5">
          {SITUATIONS.map(s => {
            const isAuto = SITUATION_INFO[s].auto
            const on = situations.includes(s)
            return (
              <label key={s} className="flex items-start gap-2.5 text-sm py-1" style={{ color: 'var(--ink)' }}>
                <input type="checkbox" name="situations" value={s} checked={on} disabled={isAuto} onChange={() => setChecked(toggle(checked, s))} className="mt-0.5" />
                <span>{SITUATION_INFO[s].label}{isAuto && <span className="ev-kicker ml-2" style={{ fontSize: 10 }}>automatique</span>}</span>
              </label>
            )
          })}
        </div>
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Pièces demandées au client</Kicker>
        <ul className="rounded-[10px] border divide-y divide-[var(--line)]" style={{ borderColor: 'var(--line)' }} data-testid="pieces-prevues">
          {preview.map((p, i) => (
            <li key={i} className="px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0"><p className="text-sm font-medium" style={{ color: 'var(--ink)' }}>{p.label}</p><p className="text-xs" style={{ color: 'var(--ink-3)' }}>{p.why}</p></div>
              <span className="ev-tag shrink-0">À déposer</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2 mt-3">
          {QUICK.filter(k => EXTRA_PIECES.includes(k)).map(k => (
            <label key={k} className="ev-btn ev-btn--ghost ev-btn--sm cursor-pointer" style={extras.includes(k) ? { borderColor: 'var(--ink)', color: 'var(--ink)' } : undefined}>
              <input type="checkbox" name="extras" value={k} checked={extras.includes(k)} onChange={() => setExtras(toggle(extras, k))} className="sr-only" />
              {extras.includes(k) ? '✓' : '+'} {PIECE_INFO[k].label}
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 mt-3">
          <label className="block"><span className="ev-label">Autre pièce (facultatif)</span><input name="otherLabel" className="ev-input" value={otherLabel} onChange={e => setOtherLabel(e.target.value)} placeholder="Ex. : bail commercial" /></label>
          <label className="block"><span className="ev-label">Motif montré au client (facultatif)</span><input name="extraReason" className="ev-input" placeholder="Le financeur le demande pour ce montant." /></label>
        </div>
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Responsable du dossier</Kicker>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="ev-label">Responsable</span>
            <select name="ownerId" defaultValue={me} className="ev-input">{team.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </label>
          <div>
            <span className="ev-label">Relances</span>
            <p className="text-sm pt-2" style={{ color: 'var(--ink-2)' }}>Automatiques : 2 puis 5 jours ouvrés sans dépôt.</p>
          </div>
        </div>
      </fieldset>

      <div className="p-4 flex flex-wrap items-center justify-end gap-2">
        {busy && <p role="status" className="text-sm mr-auto" style={{ color: 'var(--ink-2)' }}>{busy}</p>}
        {error && <p role="alert" className="ev-alert ev-alert--danger text-sm mr-auto">{error}</p>}
        <button type="submit" value="create" disabled={!!busy} className="ev-btn ev-btn--ghost">Créer sans inviter</button>
        <button type="submit" value="invite" disabled={!!busy} className="ev-btn ev-btn--primary">Créer et inviter le client</button>
      </div>
    </form>
  )
}
