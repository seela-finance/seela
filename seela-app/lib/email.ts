import { Resend } from 'resend'
import { SENSITIVE_RETENTION_DAYS } from '@/lib/pieces'
import { esc, renderEmail, withSignature } from '@/lib/email-layout'
import { financeurKind } from '@/lib/offers'
import { DEMO_EMAIL, DEMO_MODE, demoRouting } from '@/lib/demo'

export { esc }

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

const EMAIL_MODE = process.env.EMAIL_MODE ?? 'development'
const FOUNDER_EMAIL = process.env.FOUNDER_EMAIL ?? 'broutin.louis@gmail.com'
/** Expéditeur des emails de la plateforme : le domaine principal, jamais un domaine de prospection. */
export const EMAIL_FROM = process.env.EMAIL_FROM ?? 'everlease <equipe@everlease.fr>'
/** Réponse par défaut quand le dossier n'a pas encore de responsable. */
export const DEFAULT_REPLY_TO = process.env.EMAIL_REPLY_TO ?? 'contact@everlease.fr'

const APP_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr').replace(/\/+$/, '')

interface SendEmailParams {
  to: string | string[]
  subject: string
  html: string
  // Copie (ex. l'admin qui transmet un dossier) ; non envoyée hors production
  cc?: string
  // Notifications internes (équipe) : envoyées aux vrais destinataires même hors
  // production. Le garde-fou dev ne sert qu'à ne pas spammer les vrais clients.
  alwaysSend?: boolean
  /** Email de la plateforme au client : nom du modèle, consigné dans le journal des emails. */
  template?: string
  /** Dossier concerné : son responsable reçoit les réponses et signe l'email. */
  requestId?: string
  companyId?: string
  replyTo?: string
}

type Owner = { name: string | null; email: string | null }

/** Responsable du dossier (financing_requests.owner_id) : nom et email. Jamais bloquant. */
async function requestOwner(requestId: string): Promise<Owner | null> {
  try {
    const { createAdminClient, isServiceRoleConfigured } = await import('@/lib/supabase/admin')
    if (!isServiceRoleConfigured()) return null
    const db = createAdminClient()
    const { data: req, error } = await db.from('financing_requests').select('owner_id').eq('id', requestId).maybeSingle()
    const ownerId = (req as { owner_id?: string | null } | null)?.owner_id
    if (error || !ownerId) return null
    const { adminContact } = await import('@/lib/admin-contact')
    return await adminContact(db, ownerId)
  } catch {
    return null
  }
}

/** Journal des emails client (table email_log). Jamais bloquant : sans la table, rien n'est consigné. */
async function logEmail(row: {
  request_id: string | null; company_id: string | null; template: string; recipient: string; subject: string
  reply_to: string | null; status: 'sent' | 'failed' | 'redirected'; provider_id: string | null; error: string | null
}) {
  try {
    const { createAdminClient, isServiceRoleConfigured } = await import('@/lib/supabase/admin')
    if (!isServiceRoleConfigured()) return
    await createAdminClient().from('email_log').insert(row)
  } catch {
    // journal indisponible : l'email est parti quand même
  }
}

export async function sendEmail({ to, subject: rawSubject, html, cc, alwaysSend = false, template, requestId, companyId, replyTo }: SendEmailParams) {
  // Démo : tout part vers la boîte démo, même les emails de l'équipe ; sans boîte, rien ne part
  const demo = DEMO_MODE ? demoRouting(to, rawSubject, DEMO_EMAIL) : null
  if (demo && !demo.to) {
    console.log(`[DEMO] Email non envoyé (DEMO_EMAIL absent) : ${demo.subject}`)
    return { success: true, dev: true }
  }
  const subject = demo?.subject ?? rawSubject
  const live = !demo && (alwaysSend || EMAIL_MODE === 'production')
  const recipient = demo?.to ?? (live ? to : FOUNDER_EMAIL)

  // Emails client : les réponses vont au responsable du dossier, qui signe l'email
  const owner = template && requestId ? await requestOwner(requestId) : null
  const reply = replyTo ?? owner?.email ?? (template ? DEFAULT_REPLY_TO : undefined)
  const body = withSignature(html, owner?.name)

  if (!live) {
    console.log(`[${demo ? 'DEMO' : 'DEV'}] Email redirigé vers ${recipient} (destinataire réel : ${to})`)
  }

  const journal = (status: 'sent' | 'failed' | 'redirected', providerId: string | null, error: string | null) => template
    ? logEmail({
        request_id: requestId ?? null, company_id: companyId ?? null, template, recipient: Array.isArray(to) ? to.join(', ') : to,
        subject, reply_to: reply ?? null, status: live ? status : 'redirected', provider_id: providerId, error,
      })
    : Promise.resolve()

  if (!resend) {
    console.log(`[EMAIL] subject="${subject}" to="${recipient}"${reply ? ` reply-to="${reply}"` : ''}\n---\n${body.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').replace(/\s{2,}/g, ' ')}`)
    await journal('sent', null, null)
    return { success: true, dev: true }
  }

  try {
    const result = await resend.emails.send({
      from: EMAIL_FROM,
      to: recipient,
      ...(live && cc ? { cc } : {}),
      ...(reply ? { replyTo: reply } : {}),
      subject,
      html: body,
    })
    if (result.error) {
      console.error('[EMAIL] Resend error:', result.error)
      await journal('failed', null, result.error.message ?? 'Erreur Resend')
      return { success: false, error: result.error }
    }
    await journal('sent', result.data?.id ?? null, null)
    return { success: true, id: result.data?.id }
  } catch (err) {
    console.error('[EMAIL] Error:', err)
    await journal('failed', null, err instanceof Error ? err.message : 'Erreur inconnue')
    return { success: false, error: err }
  }
}

// Valeur insérée dans un sujet d'email (texte brut) : pas de retour à la ligne.
function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ')
}

const EUR = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n))
const offersLink = (requestId?: string) => `${APP_URL}/app/offres${requestId ? `/${requestId}` : ''}`

// ── Emails au financeur (inchangés, refondus au lot 5) ───────────────────────

export function emailLeaserValidation({
  leaserEmail,
  leaserName,
  referentName,
  companyName,
  siren,
  totalAmount,
  durationMonths,
  monthlyPayment,
  equipmentList,
  documentUrl,
  requestRef,
  note = '',
}: {
  leaserEmail: string
  leaserName: string
  referentName: string
  companyName: string
  siren: string
  totalAmount: number
  durationMonths: number
  monthlyPayment: number
  equipmentList: string
  documentUrl: string
  requestRef: string
  // Mot de l'équipe everlease ajouté à l'email (facultatif)
  note?: string
}) {
  const fmt = (n: number) =>
    new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)

  return {
    to: leaserEmail,
    subject: `[everlease] Nouveau dossier de financement — ${oneLine(requestRef)} — ${oneLine(companyName)}`,
    html: `
<div style="font-family:Inter,system-ui,sans-serif;max-width:580px;margin:0 auto;color:#141517">
  <div style="padding:32px 0 16px">
    <p style="font-size:20px;font-weight:600;margin:0">Nouveau dossier à étudier</p>
    <p style="color:#6B6F76;margin:4px 0 0">Réf. ${esc(requestRef)} — transmis par everlease</p>
  </div>
  ${note.trim() ? `<div style="border-left:3px solid #141517;padding:4px 0 4px 16px;margin-bottom:24px"><p style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#6B6F76;margin:0 0 6px">Mot de l'équipe everlease</p><p style="font-size:13px;white-space:pre-line;margin:0">${esc(note.trim())}</p></div>` : ''}
  <div style="background:#F2F3F4;border:1px solid #DCDEE1;border-radius:16px;padding:24px;margin-bottom:24px">
    <p style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#6B6F76;margin:0 0 12px">Entreprise</p>
    <p style="font-size:16px;font-weight:600;margin:0 0 4px">${esc(companyName)}</p>
    <p style="color:#6B6F76;font-size:13px;margin:0">SIREN ${esc(siren)}</p>
  </div>
  <div style="background:#F2F3F4;border:1px solid #DCDEE1;border-radius:16px;padding:24px;margin-bottom:24px">
    <p style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#6B6F76;margin:0 0 16px">Financement demandé</p>
    <table style="width:100%;border-collapse:collapse">
      <tr><td style="padding:6px 0;color:#6B6F76;font-size:13px">Montant HT</td><td style="padding:6px 0;text-align:right;font-weight:600;font-size:13px">${fmt(totalAmount)}</td></tr>
      <tr><td style="padding:6px 0;color:#6B6F76;font-size:13px">Durée</td><td style="padding:6px 0;text-align:right;font-weight:600;font-size:13px">${durationMonths} mois</td></tr>
      <tr><td style="padding:6px 0;color:#6B6F76;font-size:13px">Loyer mensuel indicatif</td><td style="padding:6px 0;text-align:right;font-weight:600;font-size:13px">${fmt(monthlyPayment)} HT/mois</td></tr>
    </table>
  </div>
  <div style="background:#F2F3F4;border:1px solid #DCDEE1;border-radius:16px;padding:24px;margin-bottom:24px">
    <p style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:#6B6F76;margin:0 0 12px">Équipements</p>
    <p style="font-size:13px;white-space:pre-line;margin:0">${esc(equipmentList)}</p>
  </div>
  ${documentUrl ? `<p style="margin-bottom:24px"><a href="${esc(documentUrl)}" style="display:inline-block;padding:10px 20px;background:#141517;color:#fff;border-radius:999px;text-decoration:none;font-size:13px;font-weight:500">Télécharger le document original</a><br><span style="font-size:12px;color:#6B6F76">Lien valable 7 jours.</span></p>` : ''}
  <p style="font-size:13px;color:#6B6F76">Pour confirmer ou refuser ce dossier, contactez votre référent everlease. Réf. ${esc(requestRef)}.</p>
  <hr style="border:none;border-top:1px solid #DCDEE1;margin:24px 0">
  <p style="font-size:11px;color:#6B6F76">everlease — Plateforme de financement locatif · contact@everlease.fr</p>
</div>`,
  }
}


// ── Emails de la plateforme au client (gabarit Aurore, lib/email-layout.ts) ──
// Objet court et concret, un seul bouton, jamais le nom d'un financeur ni un taux.

export function emailClientEverleaseValidated({
  userEmail, leaserName, monthlyPayment, durationMonths, requestRef, requestId,
}: {
  userEmail: string; companyName?: string; leaserName: string; monthlyPayment: number; durationMonths: number; requestRef: string; requestId?: string
}) {
  return {
    to: userEmail,
    template: 'dossier_transmis',
    subject: 'Dossier transmis au financeur',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Votre dossier est entre les mains du financeur',
      text: `Notre équipe a relu votre dossier et l'a transmis à un financeur partenaire (${financeurKind(leaserName)}). Il l'étudie et peut demander un complément : nous vous écrivons alors avec la pièce exacte.`,
      highlight: { label: 'Offre étudiée', value: EUR(monthlyPayment), unit: 'HT / mois', note: `${durationMonths} loyers mensuels` },
      cta: { label: 'Suivre mon dossier', href: offersLink(requestId) },
      disclaimer: true,
    }),
  }
}

export function emailClientLeaserConfirmed({
  userEmail, monthlyPayment, durationMonths, requestRef, requestId,
}: {
  userEmail: string; companyName?: string; leaserName?: string; monthlyPayment: number; durationMonths: number; requestRef: string; requestId?: string
}) {
  return {
    to: userEmail,
    template: 'financement_accepte',
    subject: 'Votre financement est accepté',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Le financeur a accepté votre dossier',
      text: 'Votre contrat de location est en préparation. Notre équipe vous rappelle sous 24 h ouvrées pour la signature.',
      highlight: { label: 'Votre loyer', value: EUR(monthlyPayment), unit: 'HT / mois', note: `${durationMonths} loyers mensuels` },
      cta: { label: 'Voir mon contrat', href: `${APP_URL}/app/contrats${requestId ? `/${requestId}` : ''}` },
      disclaimer: true,
    }),
  }
}

export function emailClientLeaserRefused({
  userEmail, requestRef, requestId,
}: {
  userEmail: string; companyName?: string; leaserName?: string; requestRef: string; requestId?: string
}) {
  return {
    to: userEmail,
    template: 'financeur_refus',
    subject: 'Le financeur n’a pas pu donner suite',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Le financeur n’a pas pu donner suite',
      text: 'Vos autres offres restent disponibles, et notre équipe peut présenter votre dossier à d’autres financeurs. Elle vous recontacte pour en parler.',
      cta: { label: 'Voir mes offres', href: offersLink(requestId) },
    }),
  }
}

export function emailClientRequestRefused({
  userEmail, message, requestRef,
}: {
  userEmail: string; companyName?: string
  // Message rédigé par l'équipe pour le client (le motif interne n'est jamais envoyé)
  message: string; requestRef: string; requestId?: string
}) {
  return {
    to: userEmail,
    template: 'dossier_refuse',
    subject: 'Mise à jour de votre dossier',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Nous ne pouvons pas donner suite à votre dossier',
      text: 'Notre équipe a étudié votre demande. Voici son message :',
      quote: { text: message },
      cta: { label: 'Ouvrir mon espace', href: `${APP_URL}/app/dashboard` },
    }),
  }
}

/** Offre ajoutée par l'équipe (#34). */
export function emailClientNewOffer({
  userEmail, monthlyPayment, durationMonths, requestRef, requestId,
}: { userEmail: string; companyName?: string; leaserName?: string; monthlyPayment: number; durationMonths: number; requestRef: string; requestId?: string }) {
  return {
    to: userEmail,
    template: 'nouvelle_offre',
    subject: 'Une nouvelle offre pour votre dossier',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Une nouvelle offre pour votre dossier',
      text: 'Notre équipe a obtenu une offre d’un financeur partenaire. Retrouvez-la avec vos autres offres pour la comparer.',
      highlight: { label: 'Nouvelle offre', value: EUR(monthlyPayment), unit: 'HT / mois', note: `${durationMonths} loyers mensuels` },
      cta: { label: 'Voir mes offres', href: offersLink(requestId) },
      disclaimer: true,
    }),
  }
}

/** Contre-proposition du financeur (#34) : ancien et nouveau loyer, message de l'équipe. */
export function emailClientCounterOffer({
  userEmail, previousMonthly, monthlyPayment, durationMonths, message, requestRef, requestId,
}: {
  userEmail: string; companyName?: string; leaserName?: string; previousMonthly: number | null
  monthlyPayment: number; durationMonths: number; message: string | null; requestRef: string; requestId?: string
}) {
  const changed = previousMonthly != null && Number(previousMonthly) !== Number(monthlyPayment)
  return {
    to: userEmail,
    template: 'contre_proposition',
    subject: 'Le financeur propose des conditions modifiées',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Le financeur propose des conditions modifiées',
      text: 'Examinez les nouveaux termes depuis votre espace, puis acceptez-les ou refusez-les.',
      rows: [
        { label: 'Nouveau loyer', value: `${EUR(monthlyPayment)} HT / mois`, mono: true },
        ...(changed ? [{ label: 'Loyer précédent', value: `${EUR(previousMonthly!)} HT / mois`, mono: true }] : []),
        { label: 'Durée', value: `${durationMonths} mois`, mono: true },
      ],
      ...(message ? { quote: { label: 'Le mot de notre équipe', text: message } } : {}),
      cta: { label: 'Examiner la proposition', href: offersLink(requestId) },
      disclaimer: true,
    }),
  }
}

/**
 * Invitation du client par un distributeur partenaire : le client rejoint sa demande et choisit son offre.
 * Financeur jamais nommé ; montants indicatifs avec les mentions.
 */
export function emailClientPartnerInvitation({
  clientEmail, partnerName, clientCompanyName, totalAmount, monthlyFrom, durationMonths, link, requestRef,
}: {
  clientEmail: string; partnerName: string; clientCompanyName: string; totalAmount: number
  monthlyFrom: number | null; durationMonths: number; link: string; requestRef: string
}) {
  return {
    to: clientEmail,
    template: 'invitation_partenaire',
    subject: `${oneLine(partnerName)} vous propose de financer votre équipement en loyers`,
    html: renderEmail({
      kicker: `${clientCompanyName} · dossier ${requestRef}`,
      title: `${partnerName} a préparé votre demande de financement`,
      text: `${partnerName} a préparé avec everlease le financement locatif de votre devis de ${EUR(totalAmount)} HT. Ouvrez votre espace pour suivre votre demande et choisir votre offre.`,
      ...(monthlyFrom != null
        ? { highlight: { label: 'Exemple illustratif, à partir de', value: EUR(monthlyFrom), unit: 'HT / mois', note: `${durationMonths} loyers mensuels` }, disclaimer: true }
        : {}),
      cta: { label: 'Voir mon dossier', href: link },
      footnote: `Lien personnel, valable 30 jours, réservé à ${clientEmail}. Aucune carte ni RIB demandé.`,
    }),
  }
}

// ─── Pièces du dossier (docs/pieces-et-compte.md) ──────────────────────────

/** Adresses de l'équipe pour les notifications internes (même réglage que le formulaire expert). */
export const TEAM_EMAILS = (process.env.LEADS_EMAIL ?? 'broutin.louis@gmail.com,aurelien.audelin@gmail.com').split(',').map(s => s.trim()).filter(Boolean)

/** Un client a déposé une pièce : l'équipe la contrôle depuis la fiche société. Envoyé même hors production. */
export function emailTeamPieceDeposited({ companyName, pieceLabel, companyId }: { companyName: string; pieceLabel: string; companyId: string }) {
  return {
    to: TEAM_EMAILS,
    alwaysSend: true,
    subject: `[everlease] Pièce à contrôler — ${oneLine(companyName)} · ${oneLine(pieceLabel)}`,
    html: `
<div style="font-family:Inter,system-ui,sans-serif;max-width:580px;margin:0 auto;color:#141517">
  <div style="padding:32px 0 16px">
    <p style="font-size:20px;font-weight:600;margin:0">Pièce à contrôler</p>
    <p style="color:#6B6F76;margin:4px 0 0">${esc(companyName)}</p>
  </div>
  <p style="font-size:13px;margin:0 0 20px"><strong>${esc(pieceLabel)}</strong> vient d'être déposée. À valider ou refuser depuis la fiche société.</p>
  <p style="margin-bottom:24px"><a href="${APP_URL}/admin/crm/societes/${esc(companyId)}" style="display:inline-block;padding:10px 20px;background:#141517;color:#fff;border-radius:999px;text-decoration:none;font-size:13px;font-weight:500">Ouvrir la fiche société</a></p>
</div>`,
  }
}

/** Pièce refusée par l'équipe : le client voit le motif et dépose un nouveau document (depuis son dossier s'il en a un en préparation). */
export function emailClientPieceRefused({ userEmail, pieceLabel, note, href }: { userEmail: string; companyName?: string; pieceLabel: string; note: string; href?: string }) {
  return {
    to: userEmail,
    template: 'piece_a_remplacer',
    subject: `Pièce à remplacer : ${oneLine(pieceLabel)}`,
    html: renderEmail({
      title: `${pieceLabel} : pièce à remplacer`,
      text: 'Notre équipe a relu le document déposé et ne peut pas le retenir en l’état. Les financeurs en ont besoin pour étudier votre dossier.',
      quote: { label: 'Motif', text: note },
      cta: { label: 'Remplacer la pièce', href: href ?? `${APP_URL}/app/compte` },
    }),
  }
}

/** Le financeur a accepté : il reste la pièce d'identité et le RIB pour mettre le contrat en place. */
export function emailClientContractPieces({ userEmail, requestRef }: { userEmail: string; companyName?: string; requestRef: string; requestId?: string }) {
  return {
    to: userEmail,
    template: 'pieces_contrat',
    subject: 'Dernière étape avant votre contrat',
    html: renderEmail({
      kicker: `Dossier ${requestRef}`,
      title: 'Dernière étape avant votre contrat',
      text: 'Le financeur a accepté votre dossier. Pour établir le contrat, il lui faut deux pièces :',
      steps: [
        { label: 'Pièce d’identité du dirigeant', hint: 'Recto verso, une photo suffit' },
        { label: 'RIB de la société', hint: 'Pour le prélèvement des loyers' },
      ],
      cta: { label: 'Déposer les pièces', href: `${APP_URL}/app/compte` },
      footnote: `Ces documents sont effacés de nos serveurs ${SENSITIVE_RETENTION_DAYS} jours après la mise en place du contrat.`,
    }),
  }
}

// ─── Demandes du client sur son contrat (docs/contrat-client.md) ────────────

/** Un client a fait une demande sur son contrat : l'équipe la traite depuis la fiche dossier. Envoyé même hors production. */
export function emailTeamContractRequest({ companyName, requestRef, requestId, kindLabel, message }: {
  companyName: string; requestRef: string; requestId: string; kindLabel: string; message: string
}) {
  return {
    to: TEAM_EMAILS,
    alwaysSend: true,
    subject: `[everlease] Demande client — ${oneLine(kindLabel)} · ${oneLine(companyName)} · ${oneLine(requestRef)}`,
    html: `
<div style="font-family:Inter,system-ui,sans-serif;max-width:580px;margin:0 auto;color:#141517">
  <div style="padding:32px 0 16px">
    <p style="font-size:20px;font-weight:600;margin:0">${esc(kindLabel)}</p>
    <p style="color:#6B6F76;margin:4px 0 0">${esc(companyName)} · ${esc(requestRef)}</p>
  </div>
  <div style="background:#FFFFFF;border:1px solid #DCDEE1;border-radius:16px;padding:20px;margin-bottom:24px">
    <p style="font-size:13px;margin:0;white-space:pre-line;border-left:3px solid #141517;padding-left:12px">${esc(message)}</p>
  </div>
  <p style="font-size:13px;margin:0 0 20px">À prendre en charge sous 24 h ouvrées : le client voit l'état de sa demande sur sa fiche contrat.</p>
  <p style="margin-bottom:24px"><a href="${APP_URL}/admin/dossiers/${esc(requestId)}" style="display:inline-block;padding:10px 20px;background:#141517;color:#fff;border-radius:999px;text-decoration:none;font-size:13px;font-weight:500">Ouvrir le dossier</a></p>
</div>`,
  }
}

/** L'équipe a répondu : le client lit la réponse sur sa fiche contrat. */
export function emailClientContractRequestAnswered({ userEmail, requestRef, requestId, kindLabel, answer }: {
  userEmail: string; companyName?: string; requestRef: string; requestId: string; kindLabel: string; answer: string
}) {
  return {
    to: userEmail,
    template: 'reponse_demande',
    subject: `Réponse à votre demande : ${oneLine(kindLabel)}`,
    html: renderEmail({
      kicker: `Contrat ${requestRef}`,
      title: 'Notre équipe a répondu à votre demande',
      text: kindLabel,
      quote: { text: answer },
      cta: { label: 'Voir mon contrat', href: `${APP_URL}/app/contrats/${requestId}` },
    }),
  }
}

// ─── Dossier assisté (lot 4, docs/dossier-assiste.md) ─────────────────────────
// Seulement pour les dossiers créés par l'équipe avec ce parcours : jamais une demande existante.

/** Après l'appel : « Votre dossier est prêt, il manque N éléments ». */
export function emailClientAssistedInvitation({ to, firstName, assetLabel, amount, missing, minutes, link, partnerName = null }: {
  to: string; firstName: string | null; assetLabel: string; amount: number | null; missing: string[]; minutes: number; link: string
  /** Dossier apporté par un distributeur : il est nommé, le client sait d'où vient la demande */
  partnerName?: string | null
}) {
  const n = missing.length
  const title = n === 0 ? 'Votre dossier est prêt' : `Votre dossier est prêt, il manque ${n} élément${n > 1 ? 's' : ''}`
  return {
    to,
    template: 'invitation_dossier',
    subject: oneLine(title),
    html: renderEmail({
      kicker: amount != null ? `${assetLabel} · ${EUR(amount)} HT` : assetLabel,
      title,
      text: `${partnerName ? `${firstName ? `Bonjour ${firstName}, ` : ''}${partnerName} nous a transmis votre projet de financement en loyers : notre équipe a vérifié le dossier.` : `${firstName ? `Bonjour ${firstName}, s` : 'S'}uite à notre appel, j’ai préparé votre dossier de financement.`}${n > 0 ? ` Il ne reste que ces pièces à déposer, environ ${minutes} minutes en tout :` : ' Ouvrez-le pour vérifier le besoin que nous avons noté.'}`,
      steps: missing.map(label => ({ label })),
      cta: { label: 'Compléter mon dossier', href: link },
      footnote: `Lien personnel, valable 30 jours, réservé à ${to}. Aucune carte ni RIB demandé.`,
    }),
  }
}

/** Relance 1 (2 jours ouvrés sans dépôt) : la liste exacte de ce qui manque ; relance 2 (5 jours) : proposition d'appel. */
export function emailClientDossierReminder({ to, n, assetLabel, received, missing, link }: {
  to: string; n: 1 | 2; assetLabel: string; received: string[]; missing: string[]; link: string
}) {
  const count = missing.length
  const pieces = `${count} pièce${count > 1 ? 's' : ''}`
  if (n === 1) {
    return {
      to,
      template: 'relance_dossier_1',
      subject: `Plus que ${pieces} pour votre dossier`,
      html: renderEmail({
        title: `Plus que ${pieces} pour votre dossier`,
        text: `Votre dossier pour ${assetLabel} avance${received.length ? ` : ${received.join(', ')} ${received.length > 1 ? 'sont bien arrivées' : 'est bien arrivée'}` : ''}. Il manque encore :`,
        steps: missing.map(label => ({ label })),
        cta: { label: 'Déposer mes pièces', href: link },
      }),
    }
  }
  return {
    to,
    template: 'relance_dossier_2',
    subject: 'On s’appelle pour finir votre dossier ?',
    html: renderEmail({
      title: 'On s’appelle pour finir votre dossier ?',
      text: `Il manque toujours ${pieces} à votre dossier. Si quelque chose bloque, un document introuvable ou une question sur le financement, on peut le régler ensemble en dix minutes : répondez à cet email avec vos disponibilités.`,
      steps: missing.map(label => ({ label })),
      cta: { label: 'Déposer mes pièces', href: link },
    }),
  }
}

/** L'équipe demande une pièce de plus pour un dossier en préparation : le client la dépose depuis son dossier. */
export function emailClientPieceRequested({ to, pieceLabel, hint, reason, assetLabel, link }: {
  to: string; pieceLabel: string; hint?: string | null; reason?: string | null; assetLabel: string; link: string
}) {
  return {
    to,
    template: 'piece_demandee',
    subject: `Une pièce de plus pour votre dossier : ${oneLine(pieceLabel)}`,
    html: renderEmail({
      title: `${pieceLabel} : une pièce de plus pour votre dossier`,
      text: `Pour présenter votre dossier pour ${assetLabel} aux financeurs, notre équipe a besoin d’une pièce de plus :`,
      steps: [{ label: pieceLabel, ...(hint ? { hint } : {}) }],
      ...(reason ? { quote: { label: 'Pourquoi', text: reason } } : {}),
      cta: { label: 'Déposer la pièce', href: link },
    }),
  }
}

/** Toutes les pièces nécessaires sont validées : notre équipe prend la main. */
export function emailClientDossierComplete({ to, assetLabel, link }: { to: string; assetLabel: string; link: string }) {
  return {
    to,
    template: 'dossier_complet',
    subject: 'Votre dossier est complet',
    html: renderEmail({
      kicker: assetLabel,
      title: 'Votre dossier est complet',
      text: 'Merci, nous avons tout ce qu’il faut. Notre équipe présente votre dossier aux financeurs et revient vers vous avec leurs réponses.',
      cta: { label: 'Voir mon dossier', href: link },
    }),
  }
}
