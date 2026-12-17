import 'server-only'
import { suppliersOf } from '@/lib/request-quotes'
import { loadQuotes } from '@/lib/request-quotes-store'
import type { SupabaseClient } from '@supabase/supabase-js'
import { invalidOptionProperties, syncSubmission, type HubSpotClient, type Props, type SubmissionData } from '@/lib/hubspot'
import { applyDealStage, dealPrefill, IMPORTABLE_STAGES, STAGE, type DealClient, type DealPrefill, type HubspotRecord } from '@/lib/hubspot-deals'

const API = 'https://api.hubapi.com'

/** Jeton d'une app privée HubSpot (scopes : crm.objects.contacts/companies read+write, crm.schemas.* pour le setup). */
export const isHubspotConfigured = () => !!process.env.HUBSPOT_ACCESS_TOKEN

class HubSpotError extends Error {
  constructor(readonly method: string, readonly path: string, readonly status: number, readonly body: string) {
    super(`HubSpot ${method} ${path} → ${status} ${body.slice(0, 500)}`)
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.HUBSPOT_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new HubSpotError(method, path, res.status, await res.text())
  return (res.status === 204 ? null : await res.json()) as T
}

/** Écriture tolérante : une valeur de liste refusée (option renommée dans HubSpot) est retirée, le reste passe. */
async function writeProps<T>(method: string, path: string, properties: Props, extra: Record<string, unknown> = {}): Promise<T> {
  try {
    return await call<T>(method, path, { properties, ...extra })
  } catch (e) {
    const rejected = e instanceof HubSpotError ? invalidOptionProperties(e.status, e.body) : []
    if (!rejected.length) throw e
    console.warn(`[hubspot] ${method} ${path} : valeurs refusées pour ${rejected.join(', ')}, champs ignorés`)
    const kept = Object.fromEntries(Object.entries(properties).filter(([key]) => !rejected.includes(key)))
    return call<T>(method, path, { properties: kept, ...extra })
  }
}

export const hubspotHttpClient: HubSpotClient = {
  async findOne(type, property, value) {
    const r = await call<{ results: { id: string }[] }>('POST', `/crm/v3/objects/${type}/search`, {
      filterGroups: [{ filters: [{ propertyName: property, operator: 'EQ', value }] }],
      properties: [property],
      limit: 1,
    })
    return r.results[0]?.id ?? null
  },
  async create(type, properties: Props, associations = []) {
    const r = await writeProps<{ id: string }>('POST', `/crm/v3/objects/${type}`, properties, {
      associations: associations.map(a => ({ to: { id: a.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: a.typeId }] })),
    })
    return r.id
  },
  async update(type, id, properties) {
    await writeProps('PATCH', `/crm/v3/objects/${type}/${id}`, properties)
  },
  async associate(contactId, companyId) {
    await call('PUT', `/crm/v4/objects/contacts/${contactId}/associations/default/companies/${companyId}`)
  },
  async read(type, id, properties) {
    const r = await call<{ properties: Record<string, string | null> }>('GET', `/crm/v3/objects/${type}/${id}?properties=${properties.map(encodeURIComponent).join(',')}`)
    return Object.fromEntries(Object.entries(r.properties).filter(([, v]) => v !== null)) as Props
  },
}

/**
 * Lit le dossier soumis, sa société et son contact. Dossier d'un partenaire : le contact est le client invité
 * (email saisi par le partenaire), la société est celle du client, le partenaire est noté comme apporteur.
 */
export async function loadSubmissionData(
  db: SupabaseClient,
  requestId: string,
  partnerClient: { email: string; firstName: string | null; lastName: string | null; partnerName: string } | null,
): Promise<SubmissionData> {
  const { data: request, error: requestError } = await db
    .from('financing_requests')
    .select('id, user_id, company_id, total_amount, duration_months, periodicite, document_type, supplier_name, document_number, document_date, notes')
    .eq('id', requestId)
    .maybeSingle()
  if (!request) throw new Error(`dossier introuvable${requestError ? ` : ${requestError.message}` : ''}`)

  const [{ data: lines }, { count: offerCount }, { data: profile }, { data: company }, { data: contact }] = await Promise.all([
    db.from('line_items').select('description, quantity, total_price').eq('request_id', requestId).eq('selected', true),
    db.from('offers').select('id', { count: 'exact', head: true }).eq('request_id', requestId),
    db.from('profiles').select('*').eq('id', request.user_id).maybeSingle(),
    request.company_id
      ? db.from('companies').select('*').eq('id', request.company_id).maybeSingle()
      : Promise.resolve({ data: null }),
    partnerClient ? Promise.resolve({ data: null }) : db.from('contacts').select('*').eq('user_id', request.user_id).maybeSingle(),
  ])

  const suppliers = suppliersOf(await loadQuotes(db, requestId))

  // La société CRM fait foi ; le profil (rempli à l'onboarding) complète ce qui manque.
  // Dossier partenaire : le profil est celui du partenaire, on ne le mélange pas à la société du client.
  const p = (partnerClient ? {} : profile ?? {}) as Record<string, unknown>
  const c = (company ?? {}) as Record<string, unknown>
  const k = (contact ?? {}) as Record<string, unknown>
  const pick = <T,>(...vals: unknown[]) => (vals.find(v => v !== null && v !== undefined && v !== '') ?? null) as T | null

  // Comptes antérieurs au CRM : ni contact ni email au profil, l'adresse de connexion fait foi
  let email = partnerClient?.email ?? pick<string>(k.email, p.email)
  if (!email && request.user_id) {
    const { data: auth } = await db.auth.admin.getUserById(request.user_id)
    email = auth?.user?.email ?? null
  }
  if (!email) throw new Error('aucun email pour le contact (contact, profil et compte vides)')

  return {
    request: {
      id: request.id,
      total_amount: request.total_amount === null ? null : Number(request.total_amount),
      duration_months: request.duration_months,
      periodicite: request.periodicite,
      document_type: request.document_type,
      // Plusieurs devis par dossier : tous les fournisseurs retenus dans la note
      supplier_name: suppliers.length > 1 ? suppliers.join(', ') : request.supplier_name,
      document_number: request.document_number,
      document_date: request.document_date,
      notes: request.notes,
    },
    lines: (lines ?? []).map(l => ({ description: l.description, quantity: l.quantity === null ? null : Number(l.quantity), total_price: l.total_price === null ? null : Number(l.total_price) })),
    company: {
      name: pick(c.name, p.company_name),
      siren: pick(c.siren, p.siren),
      domain: pick(c.domain),
      website: pick(c.website),
      legal_form: pick(c.legal_form, p.legal_form),
      naf_code: pick(c.naf_code, p.naf_code),
      creation_year: pick(c.creation_year, p.date_creation),
      address: pick(c.address),
      country: pick(c.country, p.country),
      sector: pick(c.sector),
      revenue_bracket: pick(c.revenue_bracket, p.revenue_bracket),
      age_bracket: pick(c.age_bracket, p.age_bracket),
      headcount_bracket: pick(c.headcount_bracket, p.headcount_bracket),
      headcount: pick(c.headcount),
      revenue_declared: pick(c.revenue_declared, p.revenue_declared),
      result_declared: pick(c.result_declared, p.result_declared),
      seela_score: pick(c.seela_score, p.seela_score),
      seela_score_grade: pick(c.seela_score_grade, p.seela_score_grade),
      attribution_channel: pick(c.attribution_channel),
    },
    contact: {
      email,
      first_name: partnerClient ? partnerClient.firstName : pick(k.first_name, p.first_name),
      last_name: partnerClient ? partnerClient.lastName : pick(k.last_name, p.last_name),
      phone: partnerClient ? null : pick(k.phone, p.phone),
      job_title: partnerClient ? null : pick(k.job_title, p.role),
      user_id: partnerClient ? null : request.user_id,
    },
    partnerName: partnerClient?.partnerName ?? null,
    offerCount: offerCount ?? 0,
  }
}

/** Un dossier garde l'id de son affaire : posé une fois, jamais écrasé (une affaire importée reste la sienne). */
async function rememberDeal(db: SupabaseClient, requestId: string, dealId: string) {
  const { error } = await db.from('financing_requests').update({ hubspot_deal_id: dealId }).eq('id', requestId).is('hubspot_deal_id', null)
  if (error) console.error('[hubspot] id de l’affaire', requestId, error.message)
}

/** Envoie le dossier soumis à HubSpot. Sans jeton (dev, tests), ne fait rien. Une erreur est journalisée, jamais remontée au client. */
export async function pushSubmissionToHubspot(
  db: SupabaseClient,
  requestId: string,
  origin: string,
  partnerClient: Parameters<typeof loadSubmissionData>[2] = null,
) {
  if (!isHubspotConfigured()) return
  try {
    const data = await loadSubmissionData(db, requestId, partnerClient)
    const { dealId } = await syncSubmission(hubspotHttpClient, data, origin)
    await rememberDeal(db, requestId, dealId)
  } catch (err) {
    console.error('[hubspot] synchronisation du dossier', requestId, err)
  }
  // Le matching est passé avant : l'affaire va directement à l'étape du dossier (offres transmises, le plus souvent)
  await syncDealStage(db, requestId)
}

// ── Affaires : lecture, import, avancement ───────────────────────────

const dealClient: DealClient = {
  async getDeal(id) {
    try {
      const r = await call<HubspotRecord>('GET', `/crm/v3/objects/deals/${id}?properties=dealstage,pipeline`)
      return { stage: r.properties.dealstage ?? null, pipeline: r.properties.pipeline ?? null }
    } catch (e) {
      if (e instanceof HubSpotError && e.status === 404) return null
      throw e
    }
  },
  async setStage(id, stage) {
    await call('PATCH', `/crm/v3/objects/deals/${id}`, { properties: { dealstage: stage } })
  },
}

/**
 * Fait avancer l'affaire du dossier selon son état (statut, liens envoyés, accord d'un financeur).
 * Sans jeton ou sans affaire : rien. Une erreur est journalisée, jamais remontée.
 */
export async function syncDealStage(db: SupabaseClient, requestId: string) {
  if (!isHubspotConfigured()) return
  try {
    const { data: req } = await db.from('financing_requests').select('status, hubspot_deal_id').eq('id', requestId).maybeSingle()
    const r = req as { status: string; hubspot_deal_id: string | null } | null
    if (!r?.hubspot_deal_id) return
    const { data: subs } = await db.from('request_submissions').select('status, sent_at').eq('request_id', requestId)
    const rows = (subs ?? []) as { status: string; sent_at: string | null }[]
    const posed = await applyDealStage(dealClient, r.hubspot_deal_id, {
      status: r.status,
      sent: rows.some(x => x.sent_at || x.status !== 'pending'),
      accepted: rows.some(x => x.status === 'accepted'),
    })
    if (posed) await db.from('financing_requests').update({ hubspot_stage: STAGE[posed] }).eq('id', requestId)
  } catch (err) {
    console.error('[hubspot] étape de l’affaire', requestId, err)
  }
}

/**
 * Dossier créé par l'équipe sans affaire : l'entreprise, le contact invité et l'affaire sont créés (ou retrouvés)
 * dans HubSpot, comme pour un dossier soumis en ligne.
 */
export async function ensureAssistedDeal(db: SupabaseClient, requestId: string, origin: string) {
  if (!isHubspotConfigured()) return
  try {
    const { data: req } = await db.from('financing_requests').select('hubspot_deal_id, invited_email, invited_name, asset_label').eq('id', requestId).maybeSingle()
    const r = req as { hubspot_deal_id: string | null; invited_email: string | null; invited_name: string | null; asset_label: string | null } | null
    if (!r || r.hubspot_deal_id || !r.invited_email) return
    const [first, ...rest] = (r.invited_name ?? '').trim().split(/\s+/)
    const data = await loadSubmissionData(db, requestId, { email: r.invited_email, firstName: first || null, lastName: rest.join(' ') || null, partnerName: '' })
    data.partnerName = null
    const { dealId } = await syncSubmission(hubspotHttpClient, data, origin, new Date(), 'créé par l’équipe everlease')
    await rememberDeal(db, requestId, dealId)
  } catch (err) {
    console.error('[hubspot] affaire du dossier assisté', requestId, err)
  }
}

export type OpenDeal = { id: string; name: string; stage: string | null; amount: number | null; createdAt: string | null }

/** Affaires du pipeline « Clients finaux » encore ouvertes, sans dossier dans l'app (les plus récentes d'abord). */
export async function loadOpenDeals(db: SupabaseClient): Promise<OpenDeal[] | null> {
  if (!isHubspotConfigured()) return null
  const r = await call<{ results: HubspotRecord[] }>('POST', '/crm/v3/objects/deals/search', {
    filterGroups: [{ filters: [
      { propertyName: 'pipeline', operator: 'EQ', value: 'default' },
      { propertyName: 'dealstage', operator: 'IN', values: IMPORTABLE_STAGES },
    ] }],
    properties: ['dealname', 'dealstage', 'amount', 'createdate'],
    sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
    limit: 100,
  })
  const ids = r.results.map(d => d.id)
  const { data: linked } = ids.length ? await db.from('financing_requests').select('hubspot_deal_id').in('hubspot_deal_id', ids) : { data: [] }
  const taken = new Set(((linked ?? []) as { hubspot_deal_id: string }[]).map(x => x.hubspot_deal_id))
  return r.results.filter(d => !taken.has(d.id)).map(d => ({
    id: d.id,
    name: d.properties.dealname ?? `Affaire ${d.id}`,
    stage: d.properties.dealstage ?? null,
    amount: d.properties.amount ? Number(d.properties.amount) : null,
    createdAt: d.properties.createdate ?? null,
  }))
}

/** Affaire, avec sa première entreprise et son premier contact, pour pré-remplir « Nouveau dossier ». */
export async function loadDealPrefill(dealId: string): Promise<DealPrefill | null> {
  if (!isHubspotConfigured()) return null
  type WithAssoc = HubspotRecord & { associations?: Record<string, { results: { id: string }[] }> }
  let deal: WithAssoc
  try {
    deal = await call<WithAssoc>('GET', `/crm/v3/objects/deals/${dealId}?properties=dealname,dealstage,pipeline,amount,duree_de_financement_souhaite&associations=companies,contacts`)
  } catch (e) {
    if (e instanceof HubSpotError && e.status === 404) return null
    throw e
  }
  const companyId = deal.associations?.companies?.results[0]?.id
  const contactId = deal.associations?.contacts?.results[0]?.id
  const [company, contact] = await Promise.all([
    companyId ? call<HubspotRecord>('GET', `/crm/v3/objects/companies/${companyId}?properties=name,siren`) : Promise.resolve(null),
    contactId ? call<HubspotRecord>('GET', `/crm/v3/objects/contacts/${contactId}?properties=firstname,lastname,email`) : Promise.resolve(null),
  ])
  return dealPrefill(deal, company, contact)
}

/**
 * Affaire ouverte du pipeline « Clients finaux » rattachée à la société de ce SIREN, encore sans dossier : le formulaire
 * propose de s'y rattacher plutôt que d'en créer une deuxième. null sans société, sans affaire ou sans jeton.
 */
export async function findCompanyOpenDeal(db: SupabaseClient, siren: string): Promise<OpenDeal | null> {
  if (!isHubspotConfigured()) return null
  const companies = await call<{ results: HubspotRecord[] }>('POST', '/crm/v3/objects/companies/search', {
    filterGroups: [{ filters: [{ propertyName: 'siren', operator: 'EQ', value: siren }] }],
    properties: ['name'],
    limit: 5,
  })
  for (const company of companies.results) {
    const r = await call<{ results: HubspotRecord[] }>('POST', '/crm/v3/objects/deals/search', {
      filterGroups: [{ filters: [
        { propertyName: 'associations.company', operator: 'EQ', value: company.id },
        { propertyName: 'pipeline', operator: 'EQ', value: 'default' },
        { propertyName: 'dealstage', operator: 'IN', values: IMPORTABLE_STAGES },
      ] }],
      properties: ['dealname', 'dealstage', 'amount', 'createdate'],
      sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
      limit: 10,
    })
    const ids = r.results.map(d => d.id)
    if (ids.length === 0) continue
    const { data: linked } = await db.from('financing_requests').select('hubspot_deal_id').in('hubspot_deal_id', ids)
    const taken = new Set(((linked ?? []) as { hubspot_deal_id: string }[]).map(x => x.hubspot_deal_id))
    const d = r.results.find(x => !taken.has(x.id))
    if (d) {
      return {
        id: d.id,
        name: d.properties.dealname ?? `Affaire ${d.id}`,
        stage: d.properties.dealstage ?? null,
        amount: d.properties.amount ? Number(d.properties.amount) : null,
        createdAt: d.properties.createdate ?? null,
      }
    }
  }
  return null
}
