import { NextResponse } from 'next/server'
import { sendEmail } from '@/lib/email'
import { recordInboundLead } from '@/lib/crm-inbound'
import { visitorAttribution } from '@/lib/attribution-store'
import { channelLabel } from '@/lib/attribution'
import { pushFormLeadToHubspot } from '@/lib/hubspot-leads-sync'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'

// Où arrivent les demandes "Parler à un expert".
// Liste d'emails séparés par des virgules, surchargeable via env LEADS_EMAIL.
const LEADS_EMAILS = (process.env.LEADS_EMAIL ?? 'broutin.louis@gmail.com,aurelien.audelin@gmail.com')
  .split(',')
  .map((e) => e.trim())
  .filter(Boolean)

interface ExpertLead {
  entreprise?: string
  prenom?: string
  nom?: string
  role?: string
  devis?: string | null // 'oui' | 'non' | null
  email?: string
  telephone?: string
  origine?: string // 'Rappel par un conseiller' | 'Fournisseurs et distributeurs' | 'Financeurs'
}

// Échappe le HTML pour éviter toute injection dans l'email.
function esc(s: string | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export async function POST(req: Request) {
  let body: ExpertLead
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Corps de requête invalide' }, { status: 400 })
  }

  const { entreprise, prenom, nom, role, devis, email, telephone, origine } = body

  // Validation des champs obligatoires.
  const missing = Object.entries({ entreprise, prenom, nom, role, email, telephone })
    .filter(([, v]) => !v || !String(v).trim())
    .map(([k]) => k)
  if (missing.length) {
    return NextResponse.json({ error: `Champs manquants : ${missing.join(', ')}` }, { status: 400 })
  }

  const devisLabel = devis === 'oui' ? 'Oui, a un devis' : devis === 'non' ? 'Pas encore' : 'Non précisé'
  const fullName = `${prenom} ${nom}`

  // ── Email à l'équipe ───────────────────────────────────────────────
  const subject = `[everlease] Demande d'expert — ${entreprise} (${fullName})`
  const html = `
  <div style="font-family:Inter,Arial,sans-serif;color:#141517;max-width:520px">
    <h2 style="margin:0 0 16px;font-size:18px">Nouvelle demande « Parler à un expert »</h2>
    <table style="border-collapse:collapse;font-size:14px;line-height:1.6">
      <tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Entreprise</td><td><strong>${esc(entreprise)}</strong></td></tr>
      <tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Contact</td><td>${esc(fullName)}</td></tr>
      <tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Rôle</td><td>${esc(role)}</td></tr>
      <tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Email</td><td><a href="mailto:${esc(email)}">${esc(email)}</a></td></tr>
      <tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Téléphone</td><td><a href="tel:${esc(telephone)}">${esc(telephone)}</a></td></tr>
      <tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Devis en main</td><td>${esc(devisLabel)}</td></tr>
      ${origine ? `<tr><td style="color:#6B6F76;padding:2px 16px 2px 0">Provenance</td><td>${esc(origine)}</td></tr>` : ''}
    </table>
    <p style="color:#6B6F76;font-size:12px;margin-top:20px">Demande envoyée depuis la landing everlease.fr</p>
  </div>`

  // ── Slack (optionnel, actif seulement si le webhook est configuré) ──
  const slackUrl = process.env.SLACK_WEBHOOK_URL
  const slackPayload = {
    text: `:wave: Nouvelle demande d'expert — *${entreprise}*`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: '🤝 Nouvelle demande « Parler à un expert »' } },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Entreprise*\n${entreprise}` },
          { type: 'mrkdwn', text: `*Contact*\n${fullName}` },
          { type: 'mrkdwn', text: `*Rôle*\n${role}` },
          { type: 'mrkdwn', text: `*Devis en main*\n${devisLabel}` },
          { type: 'mrkdwn', text: `*Email*\n${email}` },
          { type: 'mrkdwn', text: `*Téléphone*\n${telephone}` },
          ...(origine ? [{ type: 'mrkdwn', text: `*Provenance*\n${origine}` }] : []),
        ],
      },
    ],
  }

  // Le lead entre aussi dans le CRM (pré-pipe inbound). Un échec ici ne bloque ni l'email ni Slack.
  // Source du visiteur, lue pendant la requête (le cookie n'est plus accessible une fois la réponse partie)
  const attribution = await visitorAttribution()
  const crm = isServiceRoleConfigured()
    ? recordInboundLead(createAdminClient(), { entreprise: String(entreprise), prenom: String(prenom), nom: String(nom), role: String(role), email: String(email), telephone: String(telephone), devis: devisLabel, origine, attribution }).catch(err => console.error('[contact-expert] CRM', err))
    : Promise.resolve()
  // Et dans HubSpot : entreprise + contact, source Inbound, formulaire, page et canal d'acquisition
  const hubspot = pushFormLeadToHubspot({
    entreprise: String(entreprise).trim(), prenom: String(prenom).trim(), nom: String(nom).trim(), role: String(role).trim(),
    email: String(email).trim(), telephone: String(telephone).trim(), devis: devisLabel, origine: origine ?? null,
    channel: attribution ? channelLabel(attribution) : null,
  })

  // On tente les deux canaux indépendamment ; un lead n'est perdu que si les deux échouent.
  const [emailRes, slackRes] = await Promise.allSettled([
    sendEmail({ to: LEADS_EMAILS, subject, html, alwaysSend: true }),
    slackUrl
      ? fetch(slackUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(slackPayload),
        })
      : Promise.resolve(null),
  ])

  await Promise.all([crm, hubspot])
  const emailOk = emailRes.status === 'fulfilled' && emailRes.value?.success !== false
  const slackOk = !slackUrl || (slackRes.status === 'fulfilled' && (slackRes.value === null || (slackRes.value as Response).ok))

  if (!emailOk && !slackOk) {
    console.error('[contact-expert] échec email ET slack', { emailRes, slackRes })
    return NextResponse.json({ error: "Impossible d'envoyer la demande" }, { status: 502 })
  }
  if (!emailOk) console.error('[contact-expert] email en échec (slack ok)', emailRes)
  if (!slackOk) console.error('[contact-expert] slack en échec (email ok)', slackRes)

  return NextResponse.json({ success: true })
}
