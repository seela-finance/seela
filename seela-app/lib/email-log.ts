// Journal des emails de la plateforme au client (table email_log, lot 2) et responsable du dossier.
// Lecture réservée à l'admin (service role). Sans dépendance serveur : testable.
import type { SupabaseClient } from '@supabase/supabase-js'

export type EmailLogStatus = 'sent' | 'failed' | 'redirected'

export type EmailLogRow = {
  id: string
  template: string
  recipient: string
  subject: string
  reply_to: string | null
  status: EmailLogStatus
  error: string | null
  created_at: string
}

export const EMAIL_STATUS_INFO: Record<EmailLogStatus, { label: string; tag: string }> = {
  sent: { label: 'Envoyé', tag: 'ev-tag--ok' },
  failed: { label: 'Échec', tag: 'ev-tag--danger' },
  // Hors production, l'email part vers l'adresse de test, pas chez le client
  redirected: { label: 'Test', tag: '' },
}

/** Emails d'un dossier, du plus récent au plus ancien. Sans la table (migration pas encore passée) : liste vide. */
export async function loadEmailLog(db: SupabaseClient, requestId: string): Promise<EmailLogRow[]> {
  const { data, error } = await db
    .from('email_log')
    .select('id, template, recipient, subject, reply_to, status, error, created_at')
    .eq('request_id', requestId)
    .order('created_at', { ascending: false })
    .limit(50)
  return error ? [] : ((data ?? []) as EmailLogRow[])
}

export class OwnerChoiceError extends Error {}

/** Responsable choisi dans le formulaire : un membre de l'équipe, ou personne (chaîne vide). */
export function parseOwnerChoice(raw: unknown, teamIds: string[]): string | null {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (!value) return null
  if (!teamIds.includes(value)) throw new OwnerChoiceError('Ce membre ne fait pas partie de l’équipe.')
  return value
}
