'use client'

import Spinner from '@/components/admin/Spinner'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from '@/lib/documents'
import { autoSituations, EXTRA_PIECES, initialPieces, parseAmount, SITUATION_INFO, SITUATIONS, type Situation } from '@/lib/dossier'
import type { DealPrefill } from '@/lib/hubspot-deals'
import { assetLabelFromLines, selectedAmount, type QuoteLine, type QuotePrefill } from '@/lib/quote-prefill'
import { isYoungCompany, latestLiasseYear, PIECE_INFO, type PieceKind } from '@/lib/pieces'
import {
  attachTeamPieceAction, companyContextAction, createDossierAction, inviteClientAction, lookupCompanyAction, quoteUploadUrlAction, readQuoteAction,
  teamUploadUrlAction, type CompanyContext, type CompanyLookup,
} from '@/app/admin/dossier-actions'

const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`
// Pièces ajoutables d'un clic dans le formulaire (les autres depuis la fiche du dossier)
const QUICK: PieceKind[] = ['kbis', 'statuts', 'cv_dirigeant', 'plan_financement']

function Kicker({ children }: { children: React.ReactNode }) {
  return <p className="ev-kicker mb-3">{children}</p>
}

/** Marque d'un champ rempli par la lecture du devis. */
function Lu() {
  return <span className="ev-tag ev-tag--accent ml-2 align-middle" style={{ fontSize: 10, padding: '1px 6px' }}>lu sur le devis</span>
}

type Reading = { state: 'idle' } | { state: 'reading' } | { state: 'done'; prefill: QuotePrefill } | { state: 'error'; message: string }
type Found = { name: string; siren: string; siren_formatted: string; address: string }
const frDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : null)

/** Formulaire « Nouveau dossier » : société, contact, besoin, devis, situations, pièces, responsable. */
export default function NewDossierForm({ team, me, prefill = null }: { team: { id: string; name: string }[]; me: string; prefill?: DealPrefill | null }) {
  const router = useRouter()
  const devisInput = useRef<HTMLInputElement>(null)
  // Dernier SIREN demandé au registre : une réponse arrivée après une autre demande est ignorée
  const lastLookup = useRef('')
  const [siren, setSiren] = useState(prefill?.siren ?? '')
  const [company, setCompany] = useState<CompanyLookup | null>(null)
  const [looking, setLooking] = useState(Boolean(prefill?.siren))
  const [amount, setAmount] = useState(prefill?.amount != null ? String(prefill.amount) : '')
  const [devis, setDevis] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [reading, setReading] = useState<Reading>({ state: 'idle' })
  const [lines, setLines] = useState<QuoteLine[] | null>(null)
  const [email, setEmail] = useState(prefill?.email ?? '')
  const [assetLabel, setAssetLabel] = useState(prefill?.assetLabel ?? '')
  // Champs remplis par la lecture : une nouvelle lecture peut les remplacer, pas ce que l'équipe a saisi
  const [fromQuote, setFromQuote] = useState<Set<'siren' | 'email' | 'assetLabel'>>(new Set())
  const [found, setFound] = useState<Found[] | null>(null)
  const [context, setContext] = useState<CompanyContext | null>(null)
  const [dealChoice, setDealChoice] = useState<'attach' | 'new'>('attach')
  const [checked, setChecked] = useState<Situation[]>([])
  const [extras, setExtras] = useState<PieceKind[]>([])
  const [otherLabel, setOtherLabel] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const creationYear = company?.ok ? company.creationYear : null
  const read = reading.state === 'done' ? reading.prefill : null
  const quoteAmount = lines ? selectedAmount(lines) : null
  const amountValue = lines ? (quoteAmount != null ? String(quoteAmount) : '') : amount
  const auto = useMemo(() => autoSituations({ amount: parseAmount(amountValue), creationYear }), [amountValue, creationYear])
  const situations = useMemo(() => [...new Set([...auto, ...checked])], [auto, checked])
  // Une facture lue en lease-back devient la facture d'origine ; sinon le fichier est le devis
  const attachKind: PieceKind = read?.documentKind === 'facture' && situations.includes('lease_back') ? 'facture_origine' : 'devis'

  // Ce que le client verra : la pièce nécessaire du profil, puis celles du dossier
  const preview = useMemo(() => {
    const profile = isYoungCompany({ creation_year: creationYear })
      ? { label: PIECE_INFO.previsionnel.label, why: 'Profil · nécessaire' }
      : { label: `${PIECE_INFO.liasse.label} ${latestLiasseYear()}`, why: 'Profil · nécessaire' }
    const pieces = initialPieces({ situations, extras: [...extras.map(kind => ({ kind, label: null, reason: null })), ...(otherLabel.trim() ? [{ kind: 'autre' as const, label: otherLabel.trim(), reason: null }] : [])] })
      .filter(p => !(p.kind === attachKind && devis))
      .map(p => ({ label: p.label ?? PIECE_INFO[p.kind].label, why: p.source === 'equipe' ? 'Ajoutée par l’équipe' : p.kind === 'devis' ? 'Tout dossier' : situations.filter(s => SITUATION_INFO[s].pieces.includes(p.kind)).map(s => SITUATION_INFO[s].label).join(' · ') }))
    return [profile, ...pieces]
  }, [creationYear, situations, extras, otherLabel, devis, attachKind])

  async function lookup(value = siren) {
    const clean = value.replace(/\s+/g, '')
    lastLookup.current = clean
    if (!/^\d{9}$/.test(clean)) { setCompany(null); setContext(null); setLooking(false); return }
    setLooking(true)
    const [registry, ctx] = await Promise.all([lookupCompanyAction(clean), prefill ? Promise.resolve(null) : companyContextAction(clean)])
    if (lastLookup.current !== clean) return
    setCompany(registry)
    setContext(ctx)
    setDealChoice('attach')
    setLooking(false)
  }

  // Le devis reçu : envoyé dans un dossier temporaire, lu par Claude, puis le formulaire se remplit
  async function pickDevis(file: File | null) {
    if (!file) return
    setError(null)
    if (!(ALLOWED_MIME_TYPES as readonly string[]).includes(file.type)) { setError('Devis : format non supporté (PDF, JPG ou PNG).'); return }
    if (file.size > MAX_DOCUMENT_BYTES) { setError('Devis trop volumineux (20 Mo max).'); return }
    setDevis(file)
    setReading({ state: 'reading' })
    const upload = await quoteUploadUrlAction({ fileName: file.name, mimeType: file.type, size: file.size })
    const stored = upload.ok ? await createClient().storage.from('documents').uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type }) : null
    if (!upload.ok || stored?.error) { setReading({ state: 'error', message: upload.ok ? 'Envoi du devis impossible : le formulaire se remplit à la main, le devis reste joint.' : upload.message }); return }
    const result = await readQuoteAction(upload.path)
    if (!result.ok) { setReading({ state: 'error', message: result.message }); return }
    applyReading(result.prefill)
  }

  function applyReading(p: QuotePrefill) {
    const filled = new Set<'siren' | 'email' | 'assetLabel'>()
    const canFill = (key: 'siren' | 'email' | 'assetLabel', current: string) => !current.trim() || fromQuote.has(key)
    if (p.siren && canFill('siren', siren)) { setSiren(p.siren); filled.add('siren'); lookup(p.siren) }
    if (p.email && canFill('email', email)) { setEmail(p.email); filled.add('email') }
    if (p.assetLabel && canFill('assetLabel', assetLabel)) { setAssetLabel(p.assetLabel); filled.add('assetLabel') }
    setFromQuote(filled)
    setLines(p.lines)
    setFound(null)
    setChecked(c => (p.leaseBack ? [...new Set([...c, 'lease_back' as const])] : c.filter(x => x !== 'lease_back')))
    setReading({ state: 'done', prefill: p })
  }

  // Ligne cochée ou décochée : le matériel lu suit, tant que l'équipe ne l'a pas réécrit
  function toggleLine(i: number) {
    if (!lines) return
    const next = lines.map((x, j) => (j === i ? { ...x, selected: !x.selected } : x))
    setLines(next)
    if (fromQuote.has('assetLabel')) setAssetLabel(assetLabelFromLines(next) ?? '')
  }

  // « Saisir à la main » : la lecture est ignorée, le fichier reste joint
  function dropReading() {
    if (quoteAmount != null) setAmount(String(quoteAmount))
    if (read?.leaseBack) setChecked(c => c.filter(x => x !== 'lease_back'))
    setLines(null)
    setFromQuote(new Set())
    setReading({ state: 'idle' })
  }

  async function searchByName(name: string) {
    const res = await fetch(`/api/search-company?q=${encodeURIComponent(name)}`).then(r => r.json()).catch(() => null) as { results?: Found[] } | null
    setFound((res?.results ?? []).filter(r => /^\d{9}$/.test(r.siren)).slice(0, 5))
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
    data.set('attachKind', attachKind)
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
      <fieldset className="p-5" disabled={!!busy} data-testid="devis-recu">
        <Kicker>Devis reçu</Kicker>
        <input ref={devisInput} name="devis" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" aria-label="Devis reçu" onChange={e => { pickDevis(e.target.files?.[0] ?? null); e.target.value = '' }} />
        {!devis ? (
          <div
            onDragOver={e => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); pickDevis(e.dataTransfer.files?.[0] ?? null) }}
            className="rounded-[16px] border border-dashed px-5 py-7 text-center grid gap-2 justify-items-center"
            style={{ borderColor: dragging ? 'var(--accent)' : 'var(--line-strong)', background: dragging ? 'var(--accent-soft)' : 'var(--surface)' }}
          >
            <p className="font-medium" style={{ color: 'var(--ink)' }}>Déposer le devis reçu</p>
            <p className="text-sm" style={{ color: 'var(--ink-3)' }}>PDF, JPG ou PNG. Claude le lit et remplit le formulaire ; une facture fonctionne aussi (lease-back).</p>
            <button type="button" onClick={() => devisInput.current?.click()} className="ev-btn ev-btn--primary ev-btn--sm mt-1">Choisir un fichier</button>
            <p className="text-xs mt-1" style={{ color: 'var(--ink-3)' }}>Sans devis, remplissez le formulaire : il sera demandé au client.</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate" style={{ color: 'var(--ink)' }}>{devis.name}</p>
              {reading.state === 'reading' && <p role="status" aria-busy="true" className="text-xs mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--ink-3)' }}><Spinner />Claude lit le document (environ 20 secondes). Vous pouvez remplir le contact en attendant.</p>}
              {read && (
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-3)' }} data-testid="devis-lu">
                  {[read.documentKind === 'facture' ? 'Facture' : 'Devis', read.meta.document_number ? `n° ${read.meta.document_number}` : null, read.meta.document_date ? `du ${frDate(read.meta.document_date)}` : null].filter(Boolean).join(' ')}
                  {read.meta.supplier_name ? ` · ${read.meta.supplier_name}` : ''} · lu par Claude
                </p>
              )}
              {reading.state === 'idle' && <p className="text-xs mt-0.5" style={{ color: 'var(--ink-3)' }}>Saisie à la main.</p>}
              {reading.state === 'error' && <p role="alert" className="text-xs mt-0.5" style={{ color: 'var(--warning)' }}>{reading.message}</p>}
            </div>
            <span className="ev-tag ev-tag--ok shrink-0">Pièce validée à la création</span>
            {read && <button type="button" onClick={dropReading} className="ev-btn ev-btn--ghost ev-btn--sm">Saisir à la main</button>}
            <button type="button" onClick={() => devisInput.current?.click()} disabled={reading.state === 'reading'} className="ev-btn ev-btn--ghost ev-btn--sm">Changer</button>
          </div>
        )}
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Société</Kicker>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="ev-label">SIREN{fromQuote.has('siren') && <Lu />}</span>
            <input name="siren" required inputMode="numeric" aria-label="SIREN" className="ev-input ev-mono" value={siren} onChange={e => { setSiren(e.target.value); setFromQuote(f => { const n = new Set(f); n.delete('siren'); return n }) }} onBlur={() => lookup()} placeholder="123 456 789" />
          </label>
          {prefill ? (
            <div className="block">
              <span className="ev-label">Affaire HubSpot</span>
              <input type="hidden" name="hubspotDealId" value={prefill.dealId} />
              <p className="ev-input truncate" style={{ color: 'var(--ink-2)' }}>{prefill.dealName}</p>
            </div>
          ) : context?.deal ? (
            <div className="block">
              <span className="ev-label">Affaire HubSpot</span>
              <p className="text-sm pt-2" style={{ color: 'var(--ink-2)' }}>Affaire ouverte trouvée pour cette société, ci-dessous.</p>
            </div>
          ) : (
            <label className="block">
              <span className="ev-label">Affaire HubSpot (facultatif)</span>
              <input name="hubspotDealUrl" type="url" className="ev-input" placeholder="Lien de l’affaire, sinon elle est créée" />
            </label>
          )}
        </div>
        {read?.sirenNote && !siren.trim() && (
          <div className="mt-3 text-sm" style={{ color: 'var(--ink-2)' }} data-testid="siren-a-choisir">
            <p>
              {read.sirenNote === 'fournisseur' ? 'Le SIREN lu est celui du fournisseur : indiquez celui du client.' : 'Pas de SIREN client sur le devis.'}
              {read.clientName && <> Client lu : <b className="font-medium" style={{ color: 'var(--ink)' }}>{read.clientName}</b>.</>}
            </p>
            {read.clientName && !found && <button type="button" onClick={() => searchByName(read.clientName!)} className="ev-btn ev-btn--ghost ev-btn--sm mt-2">Chercher au registre</button>}
            {found && (found.length === 0 ? <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>Aucune société trouvée : saisissez le SIREN.</p> : (
              <ul className="mt-2 rounded-[10px] border divide-y divide-[var(--line)]" style={{ borderColor: 'var(--line)' }}>
                {found.map(f => (
                  <li key={f.siren} className="px-3 py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0"><p className="text-sm font-medium truncate" style={{ color: 'var(--ink)' }}>{f.name}</p><p className="text-xs truncate" style={{ color: 'var(--ink-3)' }}>{f.siren_formatted} · {f.address}</p></div>
                    <button type="button" onClick={() => { setSiren(f.siren); setFound(null); lookup(f.siren) }} className="ev-btn ev-btn--ghost ev-btn--sm shrink-0">Choisir</button>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        )}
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
        {!looking && context?.openDossier && (
          <p className="ev-alert ev-alert--warning text-sm mt-3" data-testid="dossier-ouvert">
            Cette société a déjà un dossier ouvert : {context.openDossier.label}.{' '}
            <Link href={`/admin/dossiers/${context.openDossier.id}`} className="underline">Ouvrir le dossier</Link>
          </p>
        )}
        {!looking && context?.deal && (
          <div className="grid gap-2 mt-3" data-testid="affaire-trouvee">
            {dealChoice === 'attach' && <input type="hidden" name="hubspotDealId" value={context.deal.id} />}
            <label className="flex items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm cursor-pointer" style={{ borderColor: dealChoice === 'attach' ? 'var(--accent)' : 'var(--line-strong)' }}>
              <input type="radio" name="dealChoice" checked={dealChoice === 'attach'} onChange={() => setDealChoice('attach')} className="mt-0.5" />
              <span><b className="font-medium" style={{ color: 'var(--ink)' }}>Rattacher à « {context.deal.name} »</b>{context.deal.stageLabel && <span className="ev-tag ml-2">{context.deal.stageLabel}</span>}<br /><span style={{ color: 'var(--ink-3)' }}>Affaire ouverte de cette société dans HubSpot, encore sans dossier.</span></span>
            </label>
            <label className="flex items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-sm cursor-pointer" style={{ borderColor: dealChoice === 'new' ? 'var(--accent)' : 'var(--line-strong)' }}>
              <input type="radio" name="dealChoice" checked={dealChoice === 'new'} onChange={() => setDealChoice('new')} className="mt-0.5" />
              <span><b className="font-medium" style={{ color: 'var(--ink)' }}>Créer une nouvelle affaire</b><br /><span style={{ color: 'var(--ink-3)' }}>Seulement si c’est un autre projet.</span></span>
            </label>
          </div>
        )}
        {!looking && context?.hubspotUnavailable && <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>HubSpot ne répond pas : sans lien collé, une affaire sera créée.</p>}
      </fieldset>

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Contact invité</Kicker>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="ev-label">Prénom et nom</span><input name="contactName" className="ev-input" defaultValue={prefill?.contactName ?? ''} /></label>
          <label className="block"><span className="ev-label">Email{fromQuote.has('email') && <Lu />}</span><input name="email" type="email" required aria-label="Email" className="ev-input" value={email} onChange={e => { setEmail(e.target.value); setFromQuote(f => { const n = new Set(f); n.delete('email'); return n }) }} /></label>
        </div>
        {fromQuote.has('email') && <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>L’email du devis est souvent l’adresse générale : mettez celui de la personne à inviter.</p>}
      </fieldset>

      {lines && (
        <fieldset className="p-5" disabled={!!busy} data-testid="lignes-devis">
          <Kicker>Lignes à financer</Kicker>
          <ul className="divide-y divide-[var(--line)]">
            {lines.map((l, i) => (
              <li key={i}>
                <label className="flex items-start gap-3 py-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={l.selected} disabled={l.total_price == null || l.total_price <= 0} onChange={() => toggleLine(i)} className="mt-0.5" aria-label={`Financer : ${l.description ?? `ligne ${i + 1}`}`} />
                  <span className="min-w-0 flex-1" style={{ color: l.selected ? 'var(--ink)' : 'var(--ink-3)' }}>{l.description ?? 'Ligne sans désignation'}{l.quantity != null && l.quantity !== 1 && <span style={{ color: 'var(--ink-3)' }}> · {l.quantity}</span>}</span>
                  <span className="ev-mono shrink-0" style={{ color: l.selected ? 'var(--ink)' : 'var(--ink-3)' }}>{l.total_price != null ? eur(l.total_price) : '—'}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex justify-between gap-3 pt-3 mt-1 border-t text-sm font-semibold" style={{ borderColor: 'var(--ink)', color: 'var(--ink)' }}>
            <span>Montant HT à financer</span><span className="ev-mono" data-testid="montant-lignes">{quoteAmount != null ? eur(quoteAmount) : '—'}</span>
          </div>
          <input type="hidden" name="quote" value={JSON.stringify({ lines, meta: read?.meta ?? null })} />
        </fieldset>
      )}

      <fieldset className="p-5" disabled={!!busy}>
        <Kicker>Besoin</Kicker>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <label className="block"><span className="ev-label">Matériel{fromQuote.has('assetLabel') && <Lu />}</span><input name="assetLabel" required aria-label="Matériel" className="ev-input" value={assetLabel} onChange={e => { setAssetLabel(e.target.value); setFromQuote(f => { const n = new Set(f); n.delete('assetLabel'); return n }) }} placeholder="Four mixte et chambre de pousse" /></label>
          <label className="block"><span className="ev-label">Montant HT</span><input name="amount" required={!lines} readOnly={!!lines} aria-label="Montant HT" inputMode="decimal" className="ev-input ev-mono" value={lines ? (quoteAmount != null ? Math.round(quoteAmount).toLocaleString('fr-FR') : '') : amount} onChange={e => setAmount(e.target.value)} placeholder="68 000" style={lines ? { color: 'var(--ink-2)', background: 'var(--paper)' } : undefined} /></label>
          <label className="block">
            <span className="ev-label">Durée souhaitée</span>
            <select name="durationMonths" defaultValue={String(prefill?.durationMonths && [24, 36, 48, 60, 72, 84].includes(prefill.durationMonths) ? prefill.durationMonths : 60)} className="ev-input">
              {[24, 36, 48, 60, 72, 84].map(m => <option key={m} value={m}>{m} mois</option>)}
            </select>
          </label>
        </div>
        {lines && <p className="text-xs mt-2" style={{ color: 'var(--ink-3)' }}>Le montant suit les lignes cochées.{read?.documentKind === 'facture' && ' Facture : « Lease-back » est coché, décochez-le si le client achète ce matériel.'}</p>}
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
        <button type="submit" value="create" disabled={!!busy || reading.state === 'reading'} className="ev-btn ev-btn--ghost">Créer sans inviter</button>
        <button type="submit" value="invite" disabled={!!busy || reading.state === 'reading'} className="ev-btn ev-btn--primary">Créer et inviter le client</button>
      </div>
    </form>
  )
}
