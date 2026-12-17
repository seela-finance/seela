// HubSpot : à chaque dossier soumis, le contact et l'entreprise sont créés (ou mis à jour) dans HubSpot,
// associés l'un à l'autre, le dossier devient une affaire (deal) rattachée aux deux, et il est résumé dans une note.
// Propriétés : celles du portail Everlease (structuré par Sumer, 12/2026) plus celles de lib/hubspot-properties.ts.
// Logique sans dépendance serveur : le client HTTP est injecté (lib/hubspot-sync.ts), ce qui la rend testable.
import { isWebmailDomain, normalizeDomain } from '@/lib/crm-companies'
import { requestLabel } from '@/lib/request-label'

// Associations par défaut définies par HubSpot
const NOTE_TO_CONTACT = 202
const NOTE_TO_COMPANY = 190
const NOTE_TO_DEAL = 214
const DEAL_TO_CONTACT = 3
const DEAL_TO_COMPANY = 341

/** Pipeline « Pipeline de transactions » ; un dossier soumis entre en « Dossier à monter ». */
export const DEAL_PIPELINE = 'default'
export const DEAL_STAGE_SUBMITTED = '6599801060'
/** Valeurs de la liste `duree_de_financement_souhaite` ; une autre durée reste dans la note. */
export const DEAL_DURATIONS = [24, 36, 48, 60, 72]

export type Props = Record<string, string>
type Writable = 'companies' | 'contacts' | 'deals'

export interface HubSpotClient {
  /** Premier objet dont la propriété vaut exactement `value`, ou null. */
  findOne(type: Writable, property: string, value: string): Promise<string | null>
  create(type: Writable | 'notes', properties: Props, associations?: { id: string; typeId: number }[]): Promise<string>
  update(type: Writable, id: string, properties: Props): Promise<void>
  associate(contactId: string, companyId: string): Promise<void>
  /** Valeurs actuelles de quelques propriétés d'un objet (lecture avant une mise à jour conditionnelle). */
  read?(type: Writable, id: string, properties: string[]): Promise<Props>
}

/** Tout ce que le dossier dit du client, lu en base au moment de la soumission. */
export type SubmissionData = {
  request: {
    id: string
    total_amount: number | null
    duration_months: number | null
    periodicite: string | null
    document_type: string | null
    supplier_name: string | null
    document_number: string | null
    document_date: string | null
    notes: string | null
  }
  lines: { description: string | null; quantity: number | null; total_price: number | null }[]
  company: {
    name: string | null
    siren: string | null
    domain: string | null
    website: string | null
    legal_form: string | null
    naf_code: string | null
    creation_year: number | null
    address: string | null
    country: string | null
    sector: string | null
    revenue_bracket: string | null
    age_bracket: string | null
    headcount_bracket: string | null
    headcount: number | null
    revenue_declared: number | null
    result_declared: number | null
    seela_score: number | null
    seela_score_grade: string | null
    attribution_channel: string | null
  }
  contact: {
    email: string
    first_name: string | null
    last_name: string | null
    phone: string | null
    job_title: string | null
    user_id: string | null
  }
  /** Dossier monté par un distributeur partenaire : son nom. */
  partnerName: string | null
  offerCount: number
}

/** Retire les valeurs vides : HubSpot garde alors ce qu'il a déjà, rien n'est écrasé par un blanc. */
export function compact(props: Record<string, string | number | null | undefined>): Props {
  const out: Props = {}
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined) continue
    const s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : v.trim()
    if (s) out[k] = s
  }
  return out
}

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)

/** Domaine de l'entreprise : site déclaré, sinon domaine de l'email s'il n'est pas une messagerie. */
export function companyDomain(data: SubmissionData): string | null {
  const own = normalizeDomain(data.company.domain ?? data.company.website ?? '')
  if (own && !isWebmailDomain(own)) return own
  const fromEmail = normalizeDomain(data.contact.email)
  return fromEmail && !isWebmailDomain(fromEmail) ? fromEmail : null
}

export const adminUrl = (origin: string, requestId: string) => `${origin.replace(/\/$/, '')}/admin/dossiers/${requestId}`

export function companyProperties(data: SubmissionData): Props {
  const c = data.company
  return compact({
    name: c.name,
    domain: companyDomain(data),
    address: c.address,
    country: c.country === 'FR' ? 'France' : c.country,
    founded_year: c.creation_year,
    numberofemployees: c.headcount,
    annualrevenue: num(c.revenue_declared),
    siren: c.siren,
    type: 'Client final',
    type__client_final: data.partnerName ? 'Indirect' : 'Direct',
    partenaire_rattache: data.partnerName,
    forme_juridique: c.legal_form,
    code_naf: c.naf_code,
    tranche_ca: c.revenue_bracket,
    tranche_effectif: c.headcount_bracket,
    resultat_net_declare: num(c.result_declared),
    score_everlease: num(c.seela_score),
    note_everlease: c.seela_score_grade,
    canal_acquisition: c.attribution_channel,
  })
}

/**
 * Valeurs posées seulement à la création de l'entreprise : une société déjà dans HubSpot (outbound, recommandation)
 * garde sa source et le statut que l'équipe lui a donné.
 */
export const COMPANY_CREATE_ONLY: Props = { source_prospection: 'inbound', statut: 'À contacter' }

export function contactProperties(data: SubmissionData): Props {
  const p = data.contact
  return compact({
    email: p.email.trim().toLowerCase(),
    firstname: p.first_name,
    lastname: p.last_name,
    phone: p.phone,
    jobtitle: p.job_title,
    company: data.company.name,
  })
}

// « Mode de financement souhaité » du portail (l'ancienne propriété type_financement a été retirée le 15/12/2026)
const FINANCING_MODE: Record<string, string> = { devis: 'Location financière', facture: 'Lease-back' }

/** L'affaire du dossier ; étape et pipeline ne sont posés qu'à la création (DEAL_CREATE_ONLY). */
export function dealProperties(data: SubmissionData, origin: string): Props {
  const r = data.request
  const ref = requestLabel(r)
  const doc = r.document_type ? [r.document_type === 'facture' ? 'Facture' : 'Devis', r.document_number && `n° ${r.document_number}`, r.document_date && `du ${r.document_date}`].filter(Boolean).join(' ') : null
  return compact({
    dealname: `${data.company.name ?? data.contact.email} · ${ref}`,
    amount: num(r.total_amount),
    mode_de_financement_souhaite: FINANCING_MODE[r.document_type ?? ''],
    duree_de_financement_souhaite: r.duration_months && DEAL_DURATIONS.includes(r.duration_months) ? `${r.duration_months} mois` : null,
    periodicite: r.periodicite && ['mensuelle', 'trimestrielle', 'annuelle'].includes(r.periodicite) ? r.periodicite : null,
    fournisseur: r.supplier_name,
    document_devis_facture: doc,
    reference_dossier_everlease: ref,
    lien_dossier_everlease: adminUrl(origin, r.id),
  })
}

export const DEAL_CREATE_ONLY: Props = { pipeline: DEAL_PIPELINE, dealstage: DEAL_STAGE_SUBMITTED }

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)
const eur = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € HT`)

/** Note HTML posée sur le contact et l'entreprise : le dossier tel que soumis. */
export function noteBody(data: SubmissionData, origin: string, title = 'soumis sur everlease'): string {
  const r = data.request
  const kind = r.document_type === 'facture' ? 'Lease-back (facture)' : r.document_type === 'devis' ? 'Leasing (devis)' : 'Non précisé'
  const rows: [string, string | null][] = [
    ['Type', kind],
    ['Montant à financer', eur(num(r.total_amount))],
    ['Durée', r.duration_months ? `${r.duration_months} mois` : null],
    ['Périodicité', r.periodicite],
    ['Fournisseur', r.supplier_name],
    ['Document', [r.document_number, r.document_date].filter(Boolean).join(' du ') || null],
    ['Apporté par', data.partnerName],
    ['Offres indicatives générées', String(data.offerCount)],
    ['Remarques du client', r.notes],
  ]
  const lines = data.lines.map(l => `<li>${esc(l.description ?? 'Ligne sans description')}${l.quantity ? ` × ${l.quantity}` : ''} : ${eur(num(l.total_price))}</li>`)
  return [
    `<p><strong>Dossier ${esc(requestLabel(r))} ${esc(title)}</strong></p>`,
    `<ul>${rows.filter(([, v]) => v).map(([k, v]) => `<li>${esc(k)} : ${esc(v!)}</li>`).join('')}</ul>`,
    lines.length ? `<p>Lignes financées :</p><ul>${lines.join('')}</ul>` : '',
    `<p><a href="${esc(adminUrl(origin, r.id))}">Ouvrir le dossier dans le back-office</a></p>`,
  ].join('')
}

/**
 * Crée ou met à jour l'entreprise (par SIREN, puis domaine), le contact (par email) et l'affaire (par référence du dossier),
 * les associe, puis pose la note du dossier sur les trois fiches. Rejouable : une seconde passe met à jour sans doublon
 * et ne fait pas reculer une affaire déjà avancée dans le pipeline.
 */
export async function syncSubmission(hs: HubSpotClient, data: SubmissionData, origin: string, now = new Date(), title = 'soumis sur everlease') {
  const companyProps = companyProperties(data)
  let companyId: string | null = null
  if (companyProps.siren) companyId = await hs.findOne('companies', 'siren', companyProps.siren)
  if (!companyId && companyProps.domain) companyId = await hs.findOne('companies', 'domain', companyProps.domain)
  if (companyId) await hs.update('companies', companyId, companyProps)
  else companyId = await hs.create('companies', { ...COMPANY_CREATE_ONLY, ...companyProps, name: companyProps.name ?? companyProps.domain ?? data.contact.email })

  const contactProps = contactProperties(data)
  let contactId = await hs.findOne('contacts', 'email', contactProps.email)
  if (contactId) await hs.update('contacts', contactId, contactProps)
  else contactId = await hs.create('contacts', contactProps)
  await hs.associate(contactId, companyId)

  const dealProps = dealProperties(data, origin)
  let dealId = await hs.findOne('deals', 'reference_dossier_everlease', dealProps.reference_dossier_everlease)
  if (dealId) await hs.update('deals', dealId, dealProps)
  else {
    dealId = await hs.create('deals', { ...DEAL_CREATE_ONLY, ...dealProps }, [
      { id: contactId, typeId: DEAL_TO_CONTACT },
      { id: companyId, typeId: DEAL_TO_COMPANY },
    ])
  }

  await hs.create('notes', { hs_timestamp: now.toISOString(), hs_note_body: noteBody(data, origin, title) }, [
    { id: contactId, typeId: NOTE_TO_CONTACT },
    { id: companyId, typeId: NOTE_TO_COMPANY },
    { id: dealId, typeId: NOTE_TO_DEAL },
  ])
  return { companyId, contactId, dealId }
}

/**
 * Propriétés refusées par HubSpot, lues dans le corps d'une erreur 400 : valeur hors liste (INVALID_OPTION) ou propriété
 * absente du portail (PROPERTY_DOESNT_EXIST). Le portail évolue (options et propriétés renommées) : on retire ces champs
 * et on renvoie plutôt que de perdre tout le dossier.
 */
export function invalidOptionProperties(status: number, body: string): string[] {
  if (status !== 400) return []
  try {
    const parsed = JSON.parse(body) as { message?: string }
    const start = parsed.message?.indexOf('[') ?? -1
    if (!parsed.message || start < 0) return []
    const errors = JSON.parse(parsed.message.slice(start)) as { error?: string; name?: string }[]
    return [...new Set(errors.filter(e => (e.error === 'INVALID_OPTION' || e.error === 'PROPERTY_DOESNT_EXIST') && e.name).map(e => e.name as string))]
  } catch {
    return []
  }
}
