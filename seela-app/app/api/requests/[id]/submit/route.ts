import { after } from 'next/server'
import { clientRoute } from '@/lib/client-route'
import { ClientActionError, parseSubmitPayload, submitRequest } from '@/lib/client-workflow'
import { runMatching } from '@/lib/matching'
import { analyzeSubmission } from '@/lib/credit-analyst'
import { loadPartnerContext, supabasePartnerStore } from '@/lib/partner-store'
import { parseClientInput, submitAsPartner } from '@/lib/partner-workflow'
import { prepareForTeam } from '@/lib/dossier-store'
import { assetLabelFromLines } from '@/lib/quote-prefill'
import { pushSubmissionToHubspot } from '@/lib/hubspot-sync'
import { CONSENT_VERSION } from '@/lib/transmission-text'

// Soumission d'un brouillon : lignes, total calculé côté serveur, statut, puis matching.
// Compte d'une société partenaire : le dossier est rattaché au client (SIREN) puis arrive chez notre équipe,
// qui le vérifie avant d'inviter le client (aucun email au client ici, ni offre calculée).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => null)
  const origin = new URL(req.url).origin
  return clientRoute(id, async ({ userId, store, db }) => {
    // Dossier préparé par notre équipe (lot 4) : il passe « transmis » quand ses pièces sont validées, pas par ce parcours
    const { data: assisted } = await db.from('financing_requests').select('assisted_at').eq('id', id).maybeSingle()
    if ((assisted as { assisted_at?: string | null } | null)?.assisted_at) {
      // Double envoi d'un partenaire : le dossier est déjà chez notre équipe
      const partnerCtx = await loadPartnerContext(db, userId)
      if (partnerCtx?.partnerEnabled) {
        const { data: own } = await db.from('financing_requests').select('id').eq('id', id).eq('partner_company_id', partnerCtx.companyId).maybeSingle()
        if (own) return { status: 'already', offers: 0, partner: true }
      }
      throw new ClientActionError('Ce dossier est préparé par notre équipe : déposez vos pièces depuis sa page.', 409)
    }
    const payload = parseSubmitPayload(body)
    const partnerCtx = await loadPartnerContext(db, userId)

    let partnerClient: { email: string; firstName: string | null; lastName: string | null; partnerName: string } | null = null
    if (partnerCtx?.partnerEnabled) {
      const client = parseClientInput((body as Record<string, unknown> | null)?.client)
      const result = await submitAsPartner({ partner: supabasePartnerStore(db), client: store }, userId, id, payload, client)
      if (result.status === 'already') return { status: result.status, offers: 0, partner: true }
      const lines = payload.lines.map(l => ({ description: l.description, selected: true }))
      await prepareForTeam(db, id, {
        companyId: result.clientCompanyId,
        clientEmail: client.email,
        clientName: [client.firstName, client.lastName].filter(Boolean).join(' ') || null,
        assetLabel: assetLabelFromLines(lines) ?? 'Équipement',
        amount: payload.lines.reduce((s, l) => s + (Number(l.total_price) || 0), 0),
        leaseBack: payload.documentType === 'facture',
        hasQuote: true,
      })
      partnerClient = { email: client.email, firstName: client.firstName, lastName: client.lastName, partnerName: result.partner.companyName }
    } else {
      // Lot 5 : accord du client à la transmission, demandé au récapitulatif
      if ((body as Record<string, unknown> | null)?.consent !== true) {
        throw new ClientActionError('Cochez la case pour autoriser la transmission de votre dossier.', 400)
      }
      const result = await submitRequest(store, userId, id, payload)
      if (result === 'already') return { status: result, offers: 0 }
      await db.from('financing_requests')
        .update({ consent_at: new Date().toISOString(), consent_version: CONSENT_VERSION, consent_by: userId })
        .eq('id', id).is('consent_at', null)
    }

    // L'analyse crédit (agent analyste) part après la réponse au client : elle ne le fait pas attendre,
    // et son échec ne bloque rien (reprise depuis la fiche admin ou au récapitulatif).
    after(() => analyzeSubmission(db, id))
    // Contact et entreprise créés ou mis à jour dans HubSpot, avec le dossier en note (après le matching, hors réponse)
    after(() => pushSubmissionToHubspot(db, id, origin, partnerClient))
    // Dossier distributeur : les offres se calculent quand l'équipe l'a complété (lib/dossier-store.ts)
    if (partnerClient) return { status: 'submitted', offers: 0, partner: true }

    // Le dossier est transmis même si le matching échoue : il reste « submitted »,
    // visible dans l'onglet « À traiter » du back-office.
    let offers = 0
    try {
      offers = (await runMatching(db, id)).offers
    } catch (err) {
      console.error('[submit] matching', err)
    }

    return { status: 'submitted', offers }
  })
}

