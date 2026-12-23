import 'server-only'
import { requestLabel } from '@/lib/request-label'
import { fetchRegistry, isSiren } from '@/lib/company-registry'
import { autoSituations, dossierToDo, initialPieces, parseAssistedInput, DossierInputError, SITUATION_INFO } from '@/lib/dossier'
import { loadAssistedRequest, loadDossierState } from '@/lib/dossier-store'
import { companyContext, createDossier, inviteClient, isImportPath, quoteUploadUrl, readQuote, removeImports } from '@/lib/dossier-ops'
import { parseDealId } from '@/lib/hubspot-deals'
import { isHubspotConfigured, loadDealPrefill } from '@/lib/hubspot-sync'
import { PIECE_INFO, pieceFolder } from '@/lib/pieces'
import { attachTeamPiece } from '@/lib/pieces-ops'
import type { QuotePrefill } from '@/lib/quote-prefill'
import { RS } from '@/lib/status'
import type { OpsCtx } from '@/lib/transmission-ops'
import { dossierDraft } from '@/lib/mcp/dossier-form'
import { mimeFromName } from '@/lib/mcp/piece-match'
import { storedSize } from '@/lib/mcp/pieces-tools'
import { ArgError, str, type Tool, type ToolResult } from '@/lib/mcp/protocol'
import { DOSSIER, resolveDossier } from '@/lib/mcp/transmission-tools'

// Outils MCP « Dossier » : créer un dossier comme le formulaire « Nouveau dossier » de l'admin (à partir du devis
// reçu ou à la main), puis inviter le client. Rien n'est écrit sans `confirmer` : le premier appel montre le récapitulatif.

const text = (t: string): ToolResult => ({ text: t })
const error = (t: string): ToolResult => ({ text: t, isError: true })
const eur = (n: number | null) => (n == null ? '?' : `${n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/\u202f|\u00a0/g, ' ')} € HT`)
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' })

/** Lecture gardée à côté du devis : le dossier créé reprend exactement ce que le récapitulatif a montré. */
type StoredReading = { prefill: QuotePrefill | null; message: string | null }
const readingPath = (path: string) => `${path}.lecture.json`

async function storedReading(ctx: OpsCtx, path: string): Promise<StoredReading | null> {
  const { data } = await ctx.db.storage.from('documents').download(readingPath(path))
  if (!data) return null
  try { return JSON.parse(await data.text()) as StoredReading } catch { return null }
}

async function readAndStore(ctx: OpsCtx, path: string): Promise<StoredReading> {
  const r = await readQuote(ctx, path)
  const reading: StoredReading = r.ok ? { prefill: r.prefill, message: null } : { prefill: null, message: r.message }
  const { error: e } = await ctx.db.storage.from('documents').upload(readingPath(path), JSON.stringify(reading), { contentType: 'application/json', upsert: true })
  if (e) throw new ArgError('Lecture du devis impossible à garder, réessayez.')
  return reading
}

const CREER_PROPS = {
  siren: { type: 'string', description: 'SIREN du client (9 chiffres). Repris du devis s\'il y figure.' },
  email: { type: 'string', description: 'Email du contact chez le client, celui qui recevra l\'invitation. Repris du devis s\'il y figure.' },
  contact: { type: 'string', description: 'Prénom et nom du contact.' },
  materiel: { type: 'string', description: 'Matériel à financer, en clair. Repris du devis par défaut.' },
  montant_ht: { type: 'number', description: 'Montant HT à financer. Seulement sans devis lu : avec un devis, c\'est le total des lignes retenues.' },
  duree_mois: { type: 'number', description: 'Durée souhaitée, de 12 à 84 mois. Demandez-la, ne la supposez pas.' },
  situations: { type: 'array', items: { type: 'string', enum: ['lease_back', 'occasion', 'caution'] }, description: 'Situations particulières. Montant élevé et société jeune sont ajoutés d\'office.' },
  pieces_en_plus: { type: 'array', items: { type: 'string' }, description: 'Pièces à demander en plus de celles prévues (ex. kbis, releves, statuts).' },
  piece_libre: { type: 'string', description: 'Une pièce hors liste à demander (ex. « Bail commercial »).' },
  nom_fichier: { type: 'string', description: 'Devis ou facture reçu : nom du fichier avec extension (.pdf, .jpg, .png). Premier appel sans chemin : renvoie l\'adresse de dépôt.' },
  taille_octets: { type: 'number', description: 'Taille du fichier (20 Mo max ; 5 Mo pour une image).' },
  chemin: { type: 'string', description: 'Chemin du devis déposé, renvoyé par le premier appel.' },
  lignes: { type: 'array', items: { type: 'number' }, description: 'Numéros des lignes du devis à financer, si différents de la sélection proposée.' },
  affaire_hubspot: { type: 'string', description: 'Affaire HubSpot à rattacher (id ou lien), ou « nouvelle » pour en créer une. Obligatoire à la confirmation si une affaire ouverte existe.' },
  malgre_dossier_ouvert: { type: 'boolean', description: 'true si la personne veut un second dossier alors que la société en a déjà un ouvert.' },
  confirmer: { type: 'boolean', description: 'true pour créer, après accord de la personne sur le récapitulatif.' },
}

export const DOSSIER_TOOLS: Tool<OpsCtx>[] = [
  {
    name: 'creer_dossier',
    description: 'Crée un dossier de financement préparé par l\'équipe, à partir du devis reçu ou à la main. Sans confirmer : ne crée rien et renvoie le récapitulatif (société au registre, lignes du devis, pièces demandées, dossier ou affaire HubSpot déjà existants, ce qui manque) à montrer à la personne. Avec confirmer = true et les mêmes paramètres : crée le dossier, joint le devis, crée ou rattache l\'affaire HubSpot. Avec un devis : 1) appel avec nom_fichier et taille_octets pour l\'adresse de dépôt, 2) curl, 3) appel avec chemin (lecture par IA, jusqu\'à une minute), 4) confirmation. N\'invente ni SIREN, ni email, ni durée. Aucun email au client : voir inviter_client.',
    inputSchema: { type: 'object', properties: CREER_PROPS, additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const fileName = str(args, 'nom_fichier', { max: 200 })
      const path = str(args, 'chemin', { max: 400 })
      const confirmed = args.confirmer === true

      // 1. Adresse de dépôt du devis
      if (fileName && !path) {
        const mimeType = mimeFromName(fileName)
        if (!mimeType) return error('Format non supporté : PDF, JPG ou PNG (l\'extension du nom de fichier fait foi).')
        const r = await quoteUploadUrl(ctx, { fileName, mimeType, size: Number(args.taille_octets) })
        if (!r.ok) return error(r.message)
        return text([
          'Rien n\'est créé. Déposez le devis avec :',
          `curl -sS -X PUT -H "Content-Type: ${mimeType}" --data-binary @"<chemin local du fichier>" "${r.signedUrl}"`,
          `Puis rappelez creer_dossier avec chemin = ${r.path} et les informations connues (sans confirmer).`,
        ].join('\n'))
      }

      // 2. Devis déposé : lu une fois, la lecture est gardée jusqu'à la création
      let reading: StoredReading | null = null
      let size: number | null = null
      if (path) {
        if (!isImportPath(ctx, path) || !mimeFromName(path)) return error('chemin : reprenez celui renvoyé par le premier appel.')
        size = await storedSize(ctx, path)
        if (size == null) return error('Devis introuvable : lancez d\'abord la commande curl du premier appel.')
        reading = await storedReading(ctx, path)
        if (!reading) {
          if (confirmed) return error('Ce devis n\'a pas encore été lu : appelez d\'abord sans confirmer et montrez le récapitulatif.')
          reading = await readAndStore(ctx, path)
        }
      }

      const draft = dossierDraft(args, reading?.prefill ?? null)
      if (draft.siren && !isSiren(draft.siren)) return error('SIREN invalide : 9 chiffres.')
      const [registry, context] = draft.siren
        ? await Promise.all([fetchRegistry(draft.siren), companyContext(ctx.db, draft.siren)])
        : [null, null]
      // Le registre répond aussi une fiche vide pour un numéro jamais attribué
      if (registry?.status === 'not_found' || (registry?.status === 'ok' && !registry.company.name && !registry.company.createdOn)) return error(`SIREN ${draft.siren} introuvable au registre : vérifiez-le avec la personne.`)
      const company = registry?.status === 'ok' ? registry.company : null

      // 3. Affaire HubSpot : rattacher, créer, ou demander
      const dealArg = str(args, 'affaire_hubspot', { max: 500 })
      const newDeal = /^nouvelle$/i.test(dealArg)
      const dealId = dealArg && !newDeal ? parseDealId(dealArg) : null
      if (dealArg && !newDeal && !dealId) return error('affaire_hubspot : un id, un lien d\'affaire HubSpot, ou « nouvelle ».')
      let dealLine: string
      if (!isHubspotConfigured()) dealLine = 'HubSpot : non connecté sur cet environnement, aucune affaire ne sera créée'
      else if (dealId) {
        const known = context?.deal?.id === dealId ? { name: context.deal.name, siren: draft.siren } : await loadDealPrefill(dealId).then(d => (d ? { name: d.dealName, siren: d.siren } : null)).catch(() => null)
        if (!known) return error(`Affaire HubSpot ${dealId} introuvable.`)
        if (known.siren && draft.siren && known.siren.replace(/\s+/g, '') !== draft.siren) return error(`L'affaire « ${known.name} » est rattachée à une autre société (SIREN ${known.siren}).`)
        draft.form.set('hubspotDealId', dealId)
        dealLine = `HubSpot : rattaché à l'affaire « ${known.name} »`
      } else if (newDeal) dealLine = 'HubSpot : une nouvelle affaire sera créée'
      else if (context?.deal) dealLine = `HubSpot : une affaire ouverte existe déjà, « ${context.deal.name} »${context.deal.stageLabel ? ` (${context.deal.stageLabel})` : ''}. À décider : affaire_hubspot = ${context.deal.id} pour la rattacher, ou « nouvelle »`
      else if (context?.hubspotUnavailable) dealLine = 'HubSpot ne répond pas : impossible de savoir si une affaire existe. À décider : affaire_hubspot = son id, ou « nouvelle »'
      else if (!context) dealLine = 'HubSpot : à vérifier une fois le SIREN connu'
      else dealLine = 'HubSpot : aucune affaire ouverte trouvée, une nouvelle sera créée'
      const dealToDecide = !dealArg && !!(context?.deal || context?.hubspotUnavailable)

      // 4. Mêmes contrôles que le formulaire de l'admin
      if (draft.missing.length === 0) {
        try { parseAssistedInput(draft.form, []) } catch (e) {
          if (e instanceof DossierInputError) return error(e.message)
          throw e
        }
      }

      if (!confirmed) {
        const year = company?.createdOn ? Number(company.createdOn.slice(0, 4)) : null
        const situations = [...new Set([...autoSituations({ amount: draft.amount, creationYear: year }), ...draft.situations])]
        const attach = draft.form.get('attachKind')
        const pieces = initialPieces({ situations, extras: [...draft.extras.map(kind => ({ kind, label: null, reason: null })), ...(draft.otherLabel ? [{ kind: 'autre' as const, label: draft.otherLabel, reason: null }] : [])] })
          .filter(p => !(path && p.kind === attach)).map(p => p.label ?? PIECE_INFO[p.kind].label)
        const quoteClient = reading?.prefill?.clientName
        return text([
          'RÉCAPITULATIF (rien n\'est créé)',
          `Société : ${company?.name ?? '?'}${draft.siren ? ` · SIREN ${draft.siren}` : ''}${year ? ` · créée en ${year}` : ''}${company && !company.active ? ' · ATTENTION : société cessée' : ''}${registry?.status === 'error' ? ' · registre indisponible, nom non vérifié' : ''}`,
          ...(quoteClient ? [`Client nommé sur le devis : ${quoteClient} (vérifiez que c'est la même société)`] : []),
          `Contact : ${draft.contact ?? 'sans nom'} · ${draft.email ?? 'email ?'}`,
          `Matériel : ${draft.assetLabel ?? '?'}`,
          `Montant : ${eur(draft.amount)} · Durée : ${draft.durationMonths ?? '?'} mois`,
          ...(path ? [reading?.message ? 'Devis : aucune ligne n\'a pu être lue. Donnez materiel et montant_ht d\'après le document (vérifiez-les avec la personne) ; le fichier sera joint au dossier.' : `Devis lu (${reading?.prefill?.documentKind ?? 'nature incertaine'}) :`] : []),
          ...draft.lines.map((l, i) => `  ${i + 1}. [${l.selected ? 'x' : ' '}] ${l.description ?? 'Sans description'} · ${l.quantity ?? '?'} · ${eur(l.total_price)}`),
          `Situations : ${situations.map(s => SITUATION_INFO[s].label).join(' ; ') || 'aucune'}`,
          `Pièces demandées au client, en plus de sa dernière liasse ou de son prévisionnel : ${pieces.join(', ') || 'aucune'}`,
          ...(context?.openDossier ? [`ATTENTION : cette société a déjà un dossier ouvert, ${requestLabel(context.openDossier)} (${context.openDossier.label}). Pour en créer un second : malgre_dossier_ouvert = true`] : []),
          dealLine,
          '',
          draft.missing.length ? `Il manque : ${draft.missing.join(', ')}.` : 'Montrez ce récapitulatif à la personne ; après son accord, rappelez avec les mêmes paramètres et confirmer = true.',
        ].join('\n'))
      }

      if (draft.missing.length) return error(`Il manque : ${draft.missing.join(', ')}.`)
      if (context?.openDossier && args.malgre_dossier_ouvert !== true) return error(`Cette société a déjà un dossier ouvert, ${requestLabel(context.openDossier)} (${context.openDossier.label}). Si la personne en veut un second : malgre_dossier_ouvert = true.`)
      if (dealToDecide) return error(dealLine)

      const created = await createDossier(ctx, draft.form)
      if (!created.ok) return error(created.message)
      const ref = requestLabel({ id: created.requestId })
      const out = [`Dossier ${ref} créé, en préparation : ${company?.name ?? `SIREN ${draft.siren}`} · ${draft.assetLabel} · ${eur(draft.amount)} · ${draft.durationMonths} mois.`]
      if (path && size != null) out.push(await attachQuote(ctx, created, path, size))
      out.push(`${dealLine}.`, `Fiche : ${process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr'}/admin/dossiers/${created.requestId}`,
        'Le client n\'a rien reçu : inviter_client lui envoie l\'invitation, après accord de la personne.')
      return text(out.join('\n'))
    },
  },
  {
    name: 'inviter_client',
    description: 'Invite le client à compléter son dossier : email « Votre dossier est prêt » avec un lien personnel et la liste des pièces à déposer. Sans confirmer : n\'envoie rien, montre le destinataire et les pièces. Avec confirmer = true, après accord de la personne : l\'email part. Rappelé sur un client déjà invité, renvoie l\'email avec un nouveau lien (l\'ancien ne marche plus). Seulement pour un dossier préparé par l\'équipe et encore en préparation.',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER, confirmer: { type: 'boolean', description: 'true pour envoyer, après accord de la personne.' } }, required: ['dossier'], additionalProperties: false },
    writes: true,
    async run(ctx, args) {
      const dossier = await resolveDossier(ctx.db, str(args, 'dossier', { required: true }))
      const ref = requestLabel(dossier)
      const request = await loadAssistedRequest(ctx.db, dossier.id)
      if (!request) return error(`${ref} a été déposé par le client : il a déjà son espace, pas d'invitation.`)
      if (request.status !== RS.draft) return error(`${ref} n'est plus en préparation (statut ${request.status}).`)
      if (!request.invited_email) return error(`${ref} : aucun email de contact sur ce dossier, ajoutez-le dans l'admin.`)
      if (args.confirmer !== true) {
        const { companyName, checklist } = await loadDossierState(ctx.db, request)
        const todo = dossierToDo(checklist).map(r => r.label)
        return text([
          `${ref} · ${companyName ?? 'Société ?'} · rien n'est envoyé.`,
          `Destinataire : ${request.invited_name ?? 'sans nom'} <${request.invited_email}>`,
          request.invited_at ? `Déjà invité le ${day(request.invited_at)}${request.client_joined_at ? ', espace ouvert' : ', espace pas encore ouvert'} : l'email serait renvoyé.` : 'Pas encore invité.',
          `Pièces listées dans l'email : ${todo.join(', ') || 'aucune'}`,
          'Après accord de la personne, rappelez avec confirmer = true.',
        ].join('\n'))
      }
      const r = await inviteClient(ctx, dossier.id)
      return r.ok ? text(`${ref} : ${r.message}`) : error(r.message)
    },
  },
]

/** Range le devis dans le dossier de la société et le rattache à la pièce attendue. Un échec n'annule pas le dossier. */
async function attachQuote(ctx: OpsCtx, created: { requestId: string; companyId: string; devisPieceId: string | null }, path: string, size: number): Promise<string> {
  const failed = 'ATTENTION : le devis n\'a pas pu être joint, déposez-le avec deposer_piece.'
  if (!created.devisPieceId) return failed
  const name = path.slice(path.lastIndexOf('/') + 1)
  const target = `${pieceFolder(created.companyId)}devis-${name}`
  const { error: e } = await ctx.db.storage.from('documents').move(path, target)
  if (e) { console.error('[mcp] rangement du devis', e.message); return failed }
  await removeImports(ctx, [readingPath(path)])
  const r = await attachTeamPiece(ctx, { requestId: created.requestId, requestPieceId: created.devisPieceId, path: target, fileName: name.replace(/^\d+-/, ''), mimeType: mimeFromName(name) ?? 'application/pdf', size })
  return r.ok ? 'Le document reçu est joint et validé.' : failed
}
