import { NextResponse } from 'next/server'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { dossierToDo, reminderDue } from '@/lib/dossier'
import { ASSISTED_COLUMNS, issueInvitationLink, lastClientActivity, loadDossierState, type AssistedRequest } from '@/lib/dossier-store'
import { emailClientDossierReminder, sendEmail } from '@/lib/email'
import { RS } from '@/lib/status'

// Relances des dossiers assistés (docs/dossier-assiste.md) : relance 1 après 2 jours ouvrés sans action du client,
// relance 2 après 5. Seulement les dossiers créés par l'équipe avec ce parcours (`assisted_at`), une fois
// l'invitation envoyée : aucune demande existante n'est concernée. Cron Vercel les jours ouvrés à 8 h UTC ;
// auth : `Authorization: Bearer <CRON_SECRET>`.
export const maxDuration = 60
export const dynamic = 'force-dynamic'


export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET non configurée' }, { status: 503 })
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!isServiceRoleConfigured()) return NextResponse.json({ error: SERVICE_ROLE_MISSING_MESSAGE }, { status: 503 })

  const db = createAdminClient()
  const { data, error } = await db.from('financing_requests').select(ASSISTED_COLUMNS)
    .not('assisted_at', 'is', null).not('invited_at', 'is', null).not('invited_email', 'is', null)
    .eq('status', RS.draft).is('completed_at', null).is('reminders_paused_at', null).lt('reminder_count', 2)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const now = new Date()
  const sent: string[] = []
  const failures: string[] = []
  for (const request of (data ?? []) as AssistedRequest[]) {
    try {
      const { checklist } = await loadDossierState(db, request)
      const toDo = dossierToDo(checklist)
      const n = reminderDue({
        status: request.status, invitedAt: request.invited_at, lastClientActivityAt: await lastClientActivity(db, request),
        reminderCount: request.reminder_count, pausedAt: request.reminders_paused_at, completedAt: request.completed_at, toDo: toDo.length,
      }, now)
      if (!n) continue

      // Réserve la relance (un second passage du cron ne la renvoie pas)
      const { data: claimed } = await db.from('financing_requests')
        .update({ reminder_count: n, last_reminder_at: now.toISOString() })
        .eq('id', request.id).eq('reminder_count', n - 1).select('id')
      if ((claimed ?? []).length !== 1) continue

      const received = checklist.required.filter(r => r.status === 'validee' || r.status === 'en_verification').map(r => r.label)
      const email = emailClientDossierReminder({
        to: request.invited_email!, n, assetLabel: request.asset_label ?? 'votre équipement',
        received, missing: toDo.map(r => r.label),
        link: await issueInvitationLink(db, request, now),
      })
      const result = await sendEmail({ ...email, requestId: request.id, companyId: request.company_id ?? undefined })
      if (!result.success) failures.push(`${request.id}: email non parti`)
      else sent.push(`${request.id}:${n}`)
    } catch (err) {
      failures.push(`${request.id}: ${err instanceof Error ? err.message : 'erreur'}`)
    }
  }
  if (failures.length) console.error('[cron relances-dossiers]', failures)
  return NextResponse.json({ sent, failures })
}
