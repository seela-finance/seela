// HubSpot ↔ admin (16/12/2026) : HubSpot suit la vente, l'admin suit le dossier, reliés par l'id de l'affaire.
// - « Nouveau dossier » se pré-remplit depuis une affaire (société, contact, montant, durée).
// - L'app fait avancer l'affaire du pipeline « Clients finaux » au fil du dossier, sans jamais la faire reculer.
// Logique pure : le client HTTP est injecté (lib/hubspot-sync.ts), ce qui la rend testable.

/** Portail HubSpot d'everlease : sert à reconstruire le lien d'une affaire. */
export const HUBSPOT_PORTAL_ID = process.env.HUBSPOT_PORTAL_ID ?? '149850841'

/** Étapes du pipeline « Clients finaux » (`default`). */
export const STAGE = {
  rdv: '6599730367',
  a_monter: '6599801060',
  envoye: '6599812296',
  offres: '6599753950',
  gagne: 'closedwon',
  perdu: 'closedlost',
  disqualifie: '6611076289',
} as const
export type StageKey = keyof typeof STAGE

export const STAGE_LABEL: Record<StageKey, string> = {
  rdv: 'RDV planifié',
  a_monter: 'Dossier à monter',
  envoye: 'Dossier envoyé',
  offres: 'Offres transmises',
  gagne: 'Gagné',
  perdu: 'Perdu',
  disqualifie: 'Disqualifié',
}

/** Affaires qu'on peut importer : pas encore closes, dans le pipeline des clients finaux. */
export const IMPORTABLE_STAGES: string[] = [STAGE.rdv, STAGE.a_monter, STAGE.envoye, STAGE.offres]

const ORDER: StageKey[] = ['rdv', 'a_monter', 'envoye', 'offres', 'gagne']
const CLOSED: string[] = [STAGE.gagne, STAGE.perdu, STAGE.disqualifie]

export const stageKey = (id: string | null | undefined): StageKey | null =>
  (Object.keys(STAGE) as StageKey[]).find(k => STAGE[k] === id) ?? null

export const dealUrl = (id: string) => `https://app.hubspot.com/contacts/${HUBSPOT_PORTAL_ID}/record/0-3/${id}`

/** Id d'une affaire : un nombre, ou un lien HubSpot (…/record/0-3/<id>, …/deal/<id>). */
export function parseDealId(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : ''
  if (!s) return null
  if (/^\d{4,20}$/.test(s)) return s
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' || !/(^|\.)hubspot\.com$/.test(u.hostname)) return null
    return u.pathname.match(/\/(?:record\/0-3|deal)\/(\d{4,20})(?:\/|$)/)?.[1] ?? null
  } catch {
    return null
  }
}

/** Ce que le dossier dit de son avancement. */
export type DealState = {
  status: string
  /** Un lien envoyé (ou une saisie de portail notée) à au moins un financeur. */
  sent: boolean
  /** Un financeur a donné son accord. */
  accepted: boolean
  /** Financeurs à qui le dossier est parti (lien envoyé, portail, réponse). */
  leasers?: string[]
}

/**
 * Étape visée par le dossier :
 * refus → Perdu ; accord d'un financeur ou contrat → Gagné ; offres montrées au client → Offres transmises ;
 * dossier envoyé à un financeur → Dossier envoyé ; sinon → Dossier à monter.
 */
export function targetStage(s: DealState): StageKey {
  if (s.status === 'refused') return 'perdu'
  if (s.accepted || s.status === 'leaser_confirmed' || s.status === 'active') return 'gagne'
  if (['offers_available', 'offer_selected', 'counter_offer', 'seela_validated'].includes(s.status)) return 'offres'
  if (s.sent) return 'envoye'
  return 'a_monter'
}

/**
 * Étape à poser, ou null : jamais sur une affaire close (Gagné, Perdu, Disqualifié : c'est l'équipe qui décide),
 * jamais en arrière. Perdu se pose depuis toute étape ouverte.
 */
export function nextStage(current: string | null, target: StageKey): StageKey | null {
  if (current && CLOSED.includes(current)) return null
  if (target === 'perdu') return 'perdu'
  const from = stageKey(current)
  const rank = from ? ORDER.indexOf(from) : -1
  return ORDER.indexOf(target) > rank ? target : null
}

// ── Pré-remplissage de « Nouveau dossier » ──────────────────────────────

export type HubspotRecord = { id: string; properties: Record<string, string | null | undefined> }

export type DealPrefill = {
  dealId: string
  dealName: string
  stage: string | null
  siren: string | null
  companyName: string | null
  contactName: string | null
  email: string | null
  amount: number | null
  durationMonths: number | null
  assetLabel: string | null
}

const clean = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Affaire, entreprise et contact associés → champs du formulaire. Ce qui manque reste vide. */
export function dealPrefill(deal: HubspotRecord, company: HubspotRecord | null, contact: HubspotRecord | null): DealPrefill {
  const d = deal.properties
  const siren = clean(company?.properties.siren)?.replace(/\s+/g, '') ?? null
  const amount = Number(clean(d.amount) ?? NaN)
  const months = Number(clean(d.duree_de_financement_souhaite)?.match(/\d+/)?.[0] ?? NaN)
  const name = clean(d.dealname) ?? ''
  // « Société · Matériel » : la partie après le point médian décrit souvent le besoin
  const asset = name.includes(' · ') ? clean(name.split(' · ').slice(1).join(' · ')) : null
  const fullName = [clean(contact?.properties.firstname), clean(contact?.properties.lastname)].filter(Boolean).join(' ')
  return {
    dealId: deal.id,
    dealName: name || `Affaire ${deal.id}`,
    stage: clean(d.dealstage),
    siren: siren && /^\d{9}$/.test(siren) ? siren : null,
    companyName: clean(company?.properties.name),
    contactName: fullName || null,
    email: clean(contact?.properties.email)?.toLowerCase() ?? null,
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    durationMonths: Number.isInteger(months) && months >= 12 && months <= 84 ? months : null,
    // Une référence de dossier everlease (C-XXXX-XXXX) n'est pas un matériel
    assetLabel: asset && !/^C-[0-9A-F]{4}-[0-9A-F]{4}$/i.test(asset) ? asset : null,
  }
}

// ── Avancement de l'affaire ──────────────────────────────────────────

/** Propriété texte de l'affaire, exigée par le portail à partir de « Dossier envoyé ». */
export const FINANCEURS_PROPERTY = 'financeurs_sollicites'

/**
 * « Financeurs sollicités » : la valeur actuelle (saisie à la main ou par l'app) complétée des financeurs du dossier,
 * sans doublon ni casse différente. Renvoie la nouvelle valeur, ou null si rien ne change.
 */
export function mergeFinanceurs(current: string | null | undefined, leasers: string[]): string | null {
  const names = (current ?? '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
  const seen = new Set(names.map(n => n.toLowerCase()))
  const added = leasers.map(s => s.trim()).filter(n => n && !seen.has(n.toLowerCase()) && (seen.add(n.toLowerCase()), true))
  return added.length ? [...names, ...added].join(', ') : null
}

export interface DealClient {
  getDeal(id: string): Promise<{ stage: string | null; pipeline: string | null; financeurs?: string | null } | null>
  update(id: string, properties: Record<string, string>): Promise<void>
}

/**
 * Pose l'étape visée sur l'affaire si elle avance, et complète « Financeurs sollicités » (sans quoi HubSpot refuse
 * « Dossier envoyé »), en une seule écriture. Seulement dans le pipeline « Clients finaux » et sur une affaire ouverte :
 * une affaire déplacée ailleurs (partenaires) ou close n'est pas touchée. Renvoie l'étape posée, ou null.
 */
export async function applyDealStage(hs: DealClient, dealId: string, state: DealState): Promise<StageKey | null> {
  const deal = await hs.getDeal(dealId)
  if (!deal || deal.pipeline !== 'default' || (deal.stage && CLOSED.includes(deal.stage))) return null
  const next = nextStage(deal.stage, targetStage(state))
  const financeurs = mergeFinanceurs(deal.financeurs, state.leasers ?? [])
  const properties: Record<string, string> = {
    ...(financeurs ? { [FINANCEURS_PROPERTY]: financeurs } : {}),
    ...(next ? { dealstage: STAGE[next] } : {}),
  }
  if (Object.keys(properties).length) await hs.update(dealId, properties)
  return next
}
