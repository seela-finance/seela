import 'server-only'
import { hubspotHttpClient, isHubspotConfigured } from '@/lib/hubspot-sync'
import { syncFormLead, type FormLead } from '@/lib/hubspot-leads'

/** Envoie la demande d'un formulaire du site à HubSpot. Sans jeton (dev, tests), ne fait rien. Une erreur est journalisée, jamais remontée. */
export async function pushFormLeadToHubspot(lead: FormLead) {
  if (!isHubspotConfigured()) return
  try {
    await syncFormLead(hubspotHttpClient, lead)
  } catch (err) {
    console.error('[hubspot] demande du formulaire', lead.origine ?? '', err)
  }
}
