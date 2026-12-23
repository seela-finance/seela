// HubSpot : chaque demande laissée sur un formulaire du site (« Parler à un expert », simulateur, pages secteur, métier,
// blog, distributeurs) crée ou retrouve l'entreprise et le contact dans HubSpot, source « Inbound », avec le formulaire
// d'origine, la page et le canal d'acquisition, et la demande en note. Pas d'affaire : elle naît au dépôt d'un dossier.
// Logique sans dépendance serveur (client HTTP injecté) : testable. Branchement : app/api/contact-expert/route.ts.
import { isWebmailDomain, normalizeDomain } from '@/lib/crm-companies'
import { compact, type HubSpotClient, type Props } from '@/lib/hubspot'

const NOTE_TO_CONTACT = 202
const NOTE_TO_COMPANY = 190

/** Statut d'une société qui vient de laisser une demande ; un RDV déjà planifié n'est pas défait. */
export const LEAD_STATUS = 'À contacter'
const KEEP_STATUS = new Set(['RDV planifié'])

/** Valeurs de la propriété `formulaire_origine` (lib/hubspot-properties.ts). */
export const LEAD_FORMS = ['Parler à un expert', 'Simulateur', 'Fournisseurs et distributeurs', 'Financeurs'] as const
export type LeadForm = (typeof LEAD_FORMS)[number]

export type FormLead = {
  entreprise: string
  prenom: string
  nom: string
  role: string
  email: string
  telephone: string
  /** Libellé « Devis en main » */
  devis: string
  /** Page ou bouton d'où vient la demande (« Simulateur location financière · 6 000 € HT · … », « Page métier · … ») */
  origine?: string | null
  /** Canal de la première visite (cookie ev_src), ex. « Google (naturel) » */
  channel?: string | null
}

/** Formulaire d'origine, lu dans le libellé de provenance envoyé par la page. */
export function leadForm(origine: string | null | undefined): LeadForm {
  const o = (origine ?? '').trim()
  if (/^simulateur/i.test(o)) return 'Simulateur'
  if (/^fournisseurs?|distributeur/i.test(o)) return 'Fournisseurs et distributeurs'
  if (/^financeur/i.test(o)) return 'Financeurs'
  return 'Parler à un expert'
}

const isProspect = (form: LeadForm) => form === 'Parler à un expert' || form === 'Simulateur'

export function leadDomain(email: string): string | null {
  const d = normalizeDomain(email.trim().toLowerCase())
  return d && !isWebmailDomain(d) ? d : null
}

/** Mis à jour à chaque demande : le dernier formulaire et sa page. */
export function leadCompanyProperties(lead: FormLead): Props {
  const form = leadForm(lead.origine)
  return compact({
    formulaire_origine: form,
    page_formulaire: (lead.origine ?? '').slice(0, 250) || null,
  })
}

/**
 * Posé seulement à la création : une société déjà dans HubSpot (outbound, dossier, recommandation) garde sa source,
 * son type et son canal d'acquisition. Son statut repasse à « À contacter » (syncFormLead), sauf RDV planifié.
 */
export function leadCompanyCreateProperties(lead: FormLead): Props {
  const form = leadForm(lead.origine)
  return compact({
    name: lead.entreprise.trim().slice(0, 200),
    domain: leadDomain(lead.email),
    source_prospection: 'inbound',
    statut: LEAD_STATUS,
    type: isProspect(form) ? 'Client final' : form === 'Fournisseurs et distributeurs' ? 'Distributeur' : null,
    type__client_final: isProspect(form) ? 'Direct' : null,
    canal_acquisition: lead.channel,
  })
}

const NOT_GIVEN = /^non précisé$/i

export function leadContactProperties(lead: FormLead): Props {
  return compact({
    email: lead.email.trim().toLowerCase(),
    firstname: lead.prenom.slice(0, 100),
    lastname: lead.nom.slice(0, 100),
    phone: lead.telephone.slice(0, 30),
    jobtitle: NOT_GIVEN.test(lead.role.trim()) ? null : lead.role.slice(0, 100),
    company: lead.entreprise.slice(0, 200),
  })
}

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!)

export function leadNoteBody(lead: FormLead): string {
  const rows: [string, string | null | undefined][] = [
    ['Formulaire', leadForm(lead.origine)],
    ['Provenance', lead.origine],
    ['Canal d’acquisition', lead.channel],
    ['Rôle', NOT_GIVEN.test(lead.role.trim()) ? null : lead.role],
    ['Devis en main', lead.devis],
    ['Téléphone', lead.telephone],
  ]
  return [
    `<p><strong>Demande laissée sur everlease.fr</strong></p>`,
    `<ul>${rows.filter(([, v]) => v && v.trim()).map(([k, v]) => `<li>${esc(k)} : ${esc(v!.trim())}</li>`).join('')}</ul>`,
  ].join('')
}

/**
 * Retrouve l'entreprise (domaine de l'email pro, puis nom exact) ou la crée, retrouve le contact par email ou le crée,
 * les associe et pose la demande en note sur les deux fiches. Rejouable : une seconde demande met à jour sans doublon.
 */
export async function syncFormLead(hs: HubSpotClient, lead: FormLead, now = new Date()) {
  const create = leadCompanyCreateProperties(lead)
  const props = leadCompanyProperties(lead)
  let companyId: string | null = null
  if (create.domain) companyId = await hs.findOne('companies', 'domain', create.domain)
  if (!companyId && create.name) companyId = await hs.findOne('companies', 'name', create.name)
  if (companyId) {
    // Une nouvelle demande est un lead à rappeler, quelle que soit l'histoire de la société ; sauf si un RDV est déjà posé
    const current = hs.read ? await hs.read('companies', companyId, ['statut']) : {}
    await hs.update('companies', companyId, KEEP_STATUS.has(current.statut ?? '') ? props : { ...props, statut: LEAD_STATUS })
  } else companyId = await hs.create('companies', { ...create, ...props, name: create.name ?? create.domain ?? lead.email })

  const contactProps = leadContactProperties(lead)
  let contactId = await hs.findOne('contacts', 'email', contactProps.email)
  if (contactId) await hs.update('contacts', contactId, contactProps)
  else contactId = await hs.create('contacts', contactProps)
  await hs.associate(contactId, companyId)

  await hs.create('notes', { hs_timestamp: now.toISOString(), hs_note_body: leadNoteBody(lead) }, [
    { id: contactId, typeId: NOTE_TO_CONTACT },
    { id: companyId, typeId: NOTE_TO_COMPANY },
  ])
  return { companyId, contactId }
}
