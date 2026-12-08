import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { invalidOptionProperties, syncSubmission, type HubSpotClient, type Props, type SubmissionData } from '@/lib/hubspot'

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
      supplier_name: request.supplier_name,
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
    await syncSubmission(hubspotHttpClient, data, origin)
  } catch (err) {
    console.error('[hubspot] synchronisation du dossier', requestId, err)
  }
}
