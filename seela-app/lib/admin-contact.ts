import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Nom et email de contact d'un membre de l'équipe : l'email de contact s'il est renseigné (page Équipe),
 * sinon l'email de connexion. Lecture en `*` : fonctionne avant comme après l'ajout de la colonne contact_email.
 */
export async function adminContact(db: SupabaseClient, userId: string): Promise<{ name: string | null; email: string | null }> {
  const [{ data: admin }, { data: user }] = await Promise.all([
    db.from('admins').select('*').eq('user_id', userId).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ])
  const row = admin as { name?: string | null; contact_email?: string | null } | null
  return { name: row?.name ?? null, email: row?.contact_email?.trim() || user?.user?.email || null }
}
