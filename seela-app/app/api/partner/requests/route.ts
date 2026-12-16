import { after, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { ClientActionError } from '@/lib/client-workflow'
import { supabasePartnerStore } from '@/lib/partner-store'
import { checkQuickRequest, parseQuickRequest } from '@/lib/partner-workflow'
import { createPartnerQuickRequest } from '@/lib/dossier-store'
import { analyzeSubmission } from '@/lib/credit-analyst'
import { pushSubmissionToHubspot } from '@/lib/hubspot-sync'

// Demande rapide d'un distributeur, sans devis : SIREN du client (recherche au registre), montant HT, durée,
// matériel. Comme pour un devis, le dossier arrive chez notre équipe, qui le vérifie avant d'inviter le client.
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 })
  if (!isServiceRoleConfigured()) return NextResponse.json({ error: SERVICE_ROLE_MISSING_MESSAGE }, { status: 503 })

  const db = createAdminClient()
  try {
    const input = parseQuickRequest(await req.json().catch(() => null))
    const partner = await checkQuickRequest(supabasePartnerStore(db), user.id, input)
    const { requestId } = await createPartnerQuickRequest(db, partner, input)

    const origin = new URL(req.url).origin
    after(() => analyzeSubmission(db, requestId))
    after(() => pushSubmissionToHubspot(db, requestId, origin, {
      email: input.email, firstName: input.firstName, lastName: input.lastName, partnerName: partner.companyName,
    }))
    return NextResponse.json({ status: 'submitted', requestId })
  } catch (err) {
    if (err instanceof ClientActionError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[partner] demande rapide', err)
    return NextResponse.json({ error: 'Erreur serveur, réessayez.' }, { status: 500 })
  }
}
