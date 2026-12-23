import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { requestLabel } from '@/lib/request-label'
import { loadSubmissions, type SubmissionFull } from '@/lib/transmission-store'
import { linkActive, RESPONSES } from '@/lib/transmission'
import {
  addSubmission, attachCreditNote, copyCreditNote, createLink, creditNoteUploadUrl, linkMessage, markSent, recordResponse,
  type LinkMessage, type OpsCtx,
} from '@/lib/transmission-ops'
import { ArgError, dossierRange, matchLeaser, str, type Tool, type ToolResult } from '@/lib/mcp/protocol'

// Outils MCP « Transmission » : ce que l'équipe fait depuis la fiche dossier (financeurs, note de crédit, lien,
// « J'ai envoyé », réponse), piloté depuis Claude. Aucun email ne part : Claude prépare, la personne envoie.

type Leaser = { id: string; name: string }
export type Dossier = {
  id: string; status: string; assisted_at: string | null; total_amount: number | null; duration_months: number | null
  supplier_name: string | null; asset_label: string | null; company_id: string | null; invited_name: string | null
}

const DOSSIER_COLUMNS = 'id, status, assisted_at, total_amount, duration_months, supplier_name, asset_label, company_id, invited_name, updated_at'

const eur = (n: number | null) => (n == null ? 'montant ?' : `${Math.round(Number(n)).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} € HT`)
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' }) : '')
const text = (t: string): ToolResult => ({ text: t })
const error = (t: string): ToolResult => ({ text: t, isError: true })

async function activeLeasers(db: SupabaseClient): Promise<Leaser[]> {
  const { data } = await db.from('leasers').select('id, name').eq('is_active', true).order('name')
  return (data ?? []) as Leaser[]
}

async function resolveLeaser(db: SupabaseClient, input: string): Promise<Leaser> {
  const leasers = await activeLeasers(db)
  const l = matchLeaser(input, leasers)
  if (!l) throw new ArgError(`Financeur « ${input} » introuvable. Actifs : ${leasers.map(x => x.name).join(', ')}.`)
  return l
}

export async function resolveDossier(db: SupabaseClient, input: string): Promise<Dossier> {
  const range = dossierRange(input)
  if (!range) throw new ArgError(`« ${input} » n'est pas une référence de dossier (ex. C-01AA-D4D4). Utilisez l'outil dossiers pour la trouver.`)
  const { data } = await db.from('financing_requests').select(DOSSIER_COLUMNS).gte('id', range.from).lte('id', range.to).limit(3)
  const rows = (data ?? []) as Dossier[]
  if (rows.length === 0) throw new ArgError(`Aucun dossier ${input}.`)
  if (rows.length > 1) throw new ArgError(`Plusieurs dossiers correspondent à ${input} : donnez l'identifiant complet.`)
  return rows[0]
}

/** Envoi du dossier à ce financeur ; créé si `create` (comme « Ajouter un financeur »). */
async function resolveSubmission(ctx: OpsCtx, args: Record<string, unknown>, create: boolean, key = 'financeur') {
  const dossier = await resolveDossier(ctx.db, str(args, 'dossier', { required: true }))
  const leaser = await resolveLeaser(ctx.db, str(args, key, { required: true }))
  const { data } = await ctx.db.from('request_submissions').select('id').eq('request_id', dossier.id).eq('leaser_id', leaser.id).maybeSingle()
  let submissionId = (data as { id: string } | null)?.id ?? null
  if (!submissionId) {
    if (!create) throw new ArgError(`${leaser.name} n'est pas sur le dossier ${requestLabel(dossier)}.`)
    const r = await addSubmission(ctx, dossier.id, leaser.id)
    if (!r.ok || !r.submissionId) throw new ArgError(r.message)
    submissionId = r.submissionId
  }
  return { dossier, leaser, submissionId }
}

async function companies(db: SupabaseClient, ids: string[]) {
  if (ids.length === 0) return new Map<string, { name: string; siren: string | null }>()
  const { data } = await db.from('companies').select('id, name, siren').in('id', ids)
  return new Map(((data ?? []) as { id: string; name: string; siren: string | null }[]).map(c => [c.id, c]))
}

function submissionLine(s: SubmissionFull): string {
  const parts = [s.status === 'pending' ? 'pas encore envoyé' : s.status === 'sent' ? `envoyé le ${day(s.sent_at)}` : `réponse : ${s.status} (${day(s.responded_at)})${s.response_note ? ` « ${s.response_note} »` : ''}`]
  parts.push(linkActive(s.link) ? `lien actif jusqu'au ${day(s.link!.expires_at)}` : s.link ? 'lien expiré ou révoqué' : 'pas de lien')
  const opens = s.events.filter(e => e.kind === 'open').length
  if (opens) parts.push(`${opens} ouverture${opens > 1 ? 's' : ''}`)
  parts.push(s.credit_note_name ? `note : ${s.credit_note_name}` : 'sans note de crédit')
  return `  - ${s.leaser_name} : ${parts.join(' · ')}`
}

function linkText(r: LinkMessage, reused: boolean): ToolResult {
  if (!r.ok) return error(r.message)
  return text([
    `${reused ? 'Lien actif repris' : 'Nouveau lien créé'} pour ${r.leaser}${r.contact ? ` (contact : ${r.contact})` : ''}, valable jusqu'au ${day(r.expiresAt)}.`,
    `URL : ${r.url}`, '', `Objet proposé : ${r.subject}`, '', 'Message proposé :', r.message, '',
    'Rien n\'est envoyé : une fois le message parti, appelez marquer_envoye.',
  ].join('\n'))
}

export const DOSSIER = { type: 'string', description: 'Référence du dossier : C-01AA-D4D4 (ou 01AA-D4D4, ou l\'uuid).' }
const FINANCEUR = { type: 'string', description: 'Nom du financeur tel que dans l\'admin (ex. Corhofi, Grenke, Leasecom).' }

export const TRANSMISSION_TOOLS: Tool<OpsCtx>[] = [
  {
    name: 'dossiers',
    description: 'Liste les dossiers en cours (préparés par l\'équipe ou soumis) avec, pour chacun, l\'état de l\'envoi à chaque financeur : envoyé ou non, lien actif, ouvertures, note de crédit, réponse. Filtre facultatif par nom de société ou référence.',
    inputSchema: { type: 'object', properties: { recherche: { type: 'string', description: 'Nom de société (partiel) ou référence C-XXXX-XXXX.' }, limite: { type: 'number', description: '30 par défaut, 100 au plus.' } }, additionalProperties: false },
    writes: false,
    async run(ctx, args) {
      const q = str(args, 'recherche', { max: 100 })
      const limit = Math.min(100, Math.max(1, Number(args.limite) || 30))
      let query = ctx.db.from('financing_requests').select(DOSSIER_COLUMNS).or('status.neq.draft,assisted_at.not.is.null').order('updated_at', { ascending: false }).limit(limit)
      const range = q ? dossierRange(q) : null
      if (range) query = query.gte('id', range.from).lte('id', range.to)
      else if (q) {
        const { data: cs } = await ctx.db.from('companies').select('id').ilike('name', `%${q.replace(/[%_,()]/g, ' ')}%`).limit(50)
        const ids = ((cs ?? []) as { id: string }[]).map(c => c.id)
        if (ids.length === 0) return text(`Aucune société ne correspond à « ${q} ».`)
        query = query.in('company_id', ids)
      }
      const { data, error: e } = await query
      if (e) return error(`Lecture impossible : ${e.message}`)
      const rows = (data ?? []) as Dossier[]
      if (rows.length === 0) return text('Aucun dossier.')
      const [subs, cos] = await Promise.all([loadSubmissions(ctx.db, rows.map(r => r.id)), companies(ctx.db, rows.flatMap(r => (r.company_id ? [r.company_id] : [])))])
      return text(rows.map(r => {
        const c = r.company_id ? cos.get(r.company_id) : null
        const head = [requestLabel(r), c?.name ?? r.invited_name ?? 'Société ?', c?.siren ? `SIREN ${c.siren}` : null, eur(r.total_amount),
          r.duration_months ? `${r.duration_months} mois` : null, r.supplier_name, `statut ${r.status}${r.assisted_at ? ' (préparé par l\'équipe)' : ''}`]
        const lines = subs.filter(s => s.request_id === r.id).map(submissionLine)
        return [head.filter(Boolean).join(' · '), ...(lines.length ? lines : ['  - aucun financeur'])].join('\n')
      }).join('\n\n'))
    },
  },
  {
    name: 'financeurs',
    description: 'Liste les financeurs actifs de l\'admin et leur référent.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    writes: false,
    async run(ctx) {
      const { data } = await ctx.db.from('leasers').select('name, public_kind, referent_name, referent_email, transmission_channel').eq('is_active', true).order('name')
      const rows = (data ?? []) as { name: string; public_kind: string | null; referent_name: string | null; referent_email: string | null; transmission_channel: string | null }[]
      return text(rows.map(l => `${l.name} · ${l.public_kind ?? 'type ?'} · ${l.referent_name ?? 'sans référent'}${l.referent_email ? ` <${l.referent_email}>` : ''} · canal ${l.transmission_channel ?? 'link'}`).join('\n') || 'Aucun financeur actif.')
    },
  },
  {
    name: 'ajouter_financeur',
    description: 'Ajoute un financeur à un dossier (sans effet s\'il y est déjà). Journalisé dans l\'admin.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, financeur: FINANCEUR }, required: ['dossier', 'financeur'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const { dossier, leaser } = await resolveSubmission(ctx, args, true)
      return text(`${leaser.name} est sur le dossier ${requestLabel(dossier)}.`)
    },
  },
  {
    name: 'copier_note',
    description: 'Joint à l\'envoi d\'un financeur la note de crédit déjà jointe pour un autre financeur du même dossier (le fichier est copié). Vérifiez d\'abord que la note ne nomme pas le financeur source. Ajoute le financeur cible au dossier s\'il n\'y est pas.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, depuis: { ...FINANCEUR, description: 'Financeur dont on reprend la note.' }, vers: { ...FINANCEUR, description: 'Financeur qui reçoit la note.' } }, required: ['dossier', 'depuis', 'vers'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const from = await resolveSubmission(ctx, args, false, 'depuis')
      const to = await resolveSubmission(ctx, args, true, 'vers')
      const r = await copyCreditNote(ctx, from.submissionId, to.submissionId)
      return r.ok ? text(`${requestLabel(to.dossier)} : note de ${from.leaser.name} jointe pour ${to.leaser.name}.`) : error(r.message)
    },
  },
  {
    name: 'preparer_depot_note',
    description: 'Première étape pour joindre un PDF de note de crédit local : renvoie une adresse de dépôt signée (valable 2 h) et la commande curl à lancer, puis appelez joindre_note avec le chemin renvoyé. Ajoute le financeur au dossier s\'il n\'y est pas.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, financeur: FINANCEUR, nom_fichier: { type: 'string', description: 'Nom du PDF, ex. everlease-note-credit-b-body-sport.pdf' }, taille_octets: { type: 'number', description: 'Taille du fichier en octets (20 Mo max).' } }, required: ['dossier', 'financeur', 'nom_fichier', 'taille_octets'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const { submissionId } = await resolveSubmission(ctx, args, true)
      const fileName = str(args, 'nom_fichier', { required: true, max: 200 })
      const r = await creditNoteUploadUrl(ctx, { submissionId, fileName, mimeType: 'application/pdf', size: Number(args.taille_octets) })
      if (!r.ok) return error(r.message)
      return text([
        `Chemin : ${r.path}`,
        'Déposez le fichier avec :',
        `curl -sS -X PUT -H "Content-Type: application/pdf" --data-binary @"<chemin local du PDF>" "${r.signedUrl}"`,
        `Puis appelez joindre_note avec chemin = ${r.path} et nom_fichier = ${fileName}.`,
      ].join('\n'))
    },
  },
  {
    name: 'joindre_note',
    description: 'Deuxième étape : rattache à l\'envoi le PDF déposé avec preparer_depot_note. La note apparaît alors sur le lien du financeur.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, financeur: FINANCEUR, chemin: { type: 'string', description: 'Chemin renvoyé par preparer_depot_note.' }, nom_fichier: { type: 'string' } }, required: ['dossier', 'financeur', 'chemin', 'nom_fichier'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const { dossier, leaser, submissionId } = await resolveSubmission(ctx, args, false)
      const path = str(args, 'chemin', { required: true, max: 400 })
      const { data: file } = await ctx.db.storage.from('documents').list(path.slice(0, path.lastIndexOf('/')), { search: path.slice(path.lastIndexOf('/') + 1) })
      if (!file?.length) return error('Fichier introuvable : lancez d\'abord la commande curl de preparer_depot_note.')
      const r = await attachCreditNote(ctx, { submissionId, path, fileName: str(args, 'nom_fichier', { required: true, max: 200 }) })
      return r.ok ? text(`${requestLabel(dossier)} : ${r.message} (${leaser.name})`) : error(r.message)
    },
  },
  {
    name: 'creer_lien',
    description: 'Renvoie le lien de partage du dossier pour un financeur et le message proposé (objet + corps). Reprend le lien actif s\'il y en a un ; nouveau = true en crée un autre (l\'ancien est révoqué). Ajoute le financeur au dossier s\'il n\'y est pas. N\'envoie rien.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, financeur: FINANCEUR, nouveau: { type: 'boolean', description: 'Forcer un nouveau lien (révoque l\'actuel).' } }, required: ['dossier', 'financeur'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const { submissionId } = await resolveSubmission(ctx, args, true)
      if (args.nouveau !== true) {
        const current = await linkMessage(ctx, submissionId)
        if (current.ok) return linkText(current, true)
      }
      return linkText(await createLink(ctx, submissionId), false)
    },
  },
  {
    name: 'marquer_envoye',
    description: 'À appeler une fois le lien réellement envoyé au financeur (équivaut au bouton « J\'ai envoyé le lien ») : statut envoyé, rappels internes, étape HubSpot. Ne pas appeler avant l\'envoi.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, financeur: FINANCEUR, reference: { type: 'string', description: 'Référence chez le financeur, si saisie dans son portail.' } }, required: ['dossier', 'financeur'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const { dossier, leaser, submissionId } = await resolveSubmission(ctx, args, false)
      const r = await markSent(ctx, submissionId, str(args, 'reference', { max: 120 }))
      return r.ok ? text(`${requestLabel(dossier)} · ${leaser.name} : ${r.message}`) : error(r.message)
    },
  },
  {
    name: 'noter_reponse',
    description: 'Note la réponse d\'un financeur : accepted (accord), more_info (pièce demandée, note obligatoire), refused (refus, motif obligatoire ; ferme le lien).',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, financeur: FINANCEUR, reponse: { type: 'string', enum: [...RESPONSES] }, note: { type: 'string', description: 'Motif du refus, pièce demandée ou commentaire.' } }, required: ['dossier', 'financeur', 'reponse'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const { dossier, leaser, submissionId } = await resolveSubmission(ctx, args, false)
      const r = await recordResponse(ctx, submissionId, str(args, 'reponse', { required: true }), str(args, 'note', { max: 1000 }))
      return r.ok ? text(`${requestLabel(dossier)} · ${leaser.name} : ${r.message}`) : error(r.message)
    },
  },
]

export const MCP_INSTRUCTIONS = [
  'Serveur everlease : création des dossiers, pièces et transmission aux financeurs, comme depuis la fiche dossier de l\'admin.',
  'Aucun email ne part vers un financeur : préparez les messages, la personne les envoie, puis appelez marquer_envoye.',
  'Seuls demander_piece (si le client est invité) et inviter_client écrivent au client : confirmez avec la personne avant de les appeler.',
  'creer_dossier : appelez d\'abord sans confirmer, montrez le récapitulatif à la personne, puis rappelez avec confirmer = true après son accord.',
  'Ne jamais montrer à un client le nom d\'un financeur ni un lien de partage : ils sont réservés au financeur concerné.',
].join(' ')
