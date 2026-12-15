'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'
import { isUuid } from '@/lib/admin-request-detail'
import { completeIfReady } from '@/lib/dossier-store'
import { CONSENT_VERSION } from '@/lib/transmission'
import { RS } from '@/lib/status'

export type ConsentState = { ok: boolean; message: string } | null

/**
 * Lot 5 : le client autorise everlease à transmettre son dossier aux financeurs partenaires pour étude.
 * Horodaté avec la version du texte. Si toutes ses pièces sont déjà validées, le dossier passe « transmis ».
 */
export async function giveConsentAction(_prev: ConsentState, form: FormData): Promise<ConsentState> {
  const requestId = String(form.get('requestId') ?? '')
  if (form.get('consent') !== 'on') return { ok: false, message: 'Cochez la case pour donner votre accord.' }
  if (!isUuid(requestId) || !isServiceRoleConfigured()) return { ok: false, message: 'Dossier introuvable.' }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'Reconnectez-vous pour continuer.' }

  // Le dossier doit être le sien (lecture avec ses droits), préparé par notre équipe et encore en préparation
  const { data: request } = await supabase.from('financing_requests').select('id, status, assisted_at').eq('id', requestId).eq('user_id', user.id).maybeSingle()
  const r = request as { id: string; status: string; assisted_at: string | null } | null
  if (!r || !r.assisted_at) return { ok: false, message: 'Dossier introuvable.' }
  if (r.status !== RS.draft) return { ok: true, message: 'Votre dossier est déjà transmis.' }

  const db = createAdminClient()
  const { error } = await db.from('financing_requests')
    .update({ consent_at: new Date().toISOString(), consent_version: CONSENT_VERSION, consent_by: user.id })
    .eq('id', requestId).is('consent_at', null)
  if (error) return { ok: false, message: 'Enregistrement impossible, réessayez.' }
  const transmitted = await completeIfReady(db, requestId).catch(() => false)
  revalidatePath(`/app/offres/${requestId}`)
  revalidatePath('/app/offres')
  return { ok: true, message: transmitted ? 'Merci : votre dossier est transmis à notre équipe.' : 'Merci, votre accord est enregistré.' }
}
