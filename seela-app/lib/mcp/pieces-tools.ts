import 'server-only'
import { requestLabel } from '@/lib/request-label'
import { loadAssistedRequest, loadDossierState, loadRequestPieces } from '@/lib/dossier-store'
import { loadCompanyPieces } from '@/lib/pieces-store'
import { PIECE_INFO, PIECE_STATUS_LABEL, pieceChecklist, TEAM_PROFILE_KINDS, type ChecklistRow, type PieceKind } from '@/lib/pieces'
import { attachTeamPiece, attachTeamProfilePiece, requestPiece, teamPieceUploadUrl, teamProfileUploadUrl, type UploadUrl } from '@/lib/pieces-ops'
import type { OpsCtx } from '@/lib/transmission-ops'
import { ArgError, str, type Tool, type ToolResult } from '@/lib/mcp/protocol'
import { matchPieceKind, mimeFromName, PIECE_CHOICES, yearArg } from '@/lib/mcp/piece-match'
import { DOSSIER, resolveDossier, type Dossier } from '@/lib/mcp/transmission-tools'

// Outils MCP « Pièces » : ce que l'équipe fait depuis un dossier préparé (lot 4) : voir les pièces, en demander une
// (le client reçoit un email s'il est déjà invité), déposer à sa place un fichier reçu par email.

const text = (t: string): ToolResult => ({ text: t })
const error = (t: string): ToolResult => ({ text: t, isError: true })
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }) : '')

const PIECE = { type: 'string', description: `Pièce, en clair ou par code : liasse, kbis, situation, releves, statuts, previsionnel, devis, plan_financement, cv_dirigeant, apport, facture_origine, inscriptions, photos, caution_identite, caution_comptes, autre.` }

function pieceKind(args: Record<string, unknown>): PieceKind {
  const input = str(args, 'piece', { required: true, max: 120 })
  const kind = matchPieceKind(input)
  if (!kind) throw new ArgError(`Pièce « ${input} » non reconnue. Possibles : ${PIECE_CHOICES}.`)
  return kind
}

function rowLine(r: ChecklistRow): string {
  const status = PIECE_STATUS_LABEL[r.status]
  const file = r.doc?.file_name ? ` · ${r.doc.file_name}` : ''
  return `  - ${r.label} : ${status}${file}${r.notice ? ` · signalé : ${r.notice}` : ''}`
}

async function piecesText(ctx: OpsCtx, dossier: Dossier): Promise<string> {
  const head = requestLabel(dossier)
  const request = await loadAssistedRequest(ctx.db, dossier.id)
  if (request) {
    const { companyName, checklist, progress } = await loadDossierState(ctx.db, request)
    const invite = request.invited_at && request.invited_email
      ? `client invité le ${day(request.invited_at)} (${request.invited_email}) : une pièce demandée lui est envoyée par email`
      : 'client pas encore invité : une pièce demandée n\'envoie pas d\'email, l\'invitation la listera'
    return [
      `${head} · ${companyName ?? 'Société ?'} · ${progress.done}/${progress.total} pièces validées · statut ${request.status}`,
      invite, '', 'Nécessaires :', ...checklist.required.map(rowLine),
      ...(checklist.bonus.length ? ['', 'En plus :', ...checklist.bonus.map(rowLine)] : []),
    ].join('\n')
  }
  if (!dossier.company_id) return `${head} : dossier sans société.`
  const [{ data: co }, docs] = await Promise.all([
    ctx.db.from('companies').select('name, creation_year').eq('id', dossier.company_id).maybeSingle(),
    loadCompanyPieces(ctx.db, dossier.company_id),
  ])
  const company = co as { name: string | null; creation_year: number | null } | null
  const rows = pieceChecklist({ creation_year: company?.creation_year ?? null }, docs, 'dossier')
  return [
    `${head} · ${company?.name ?? 'Société ?'} · dossier déposé par le client (pas préparé par l'équipe) : pièces du profil de la société`,
    'On ne peut pas y demander de pièce ; on peut déposer une pièce du profil (liasse, Kbis, situation…).', '',
    ...rows.map(rowLine),
  ].join('\n')
}

function uploadText(r: UploadUrl, fileName: string, mime: string, args: Record<string, unknown>): ToolResult {
  if (!r.ok) return error(r.message)
  const again = ['dossier', 'piece', 'annee', 'libelle'].filter(k => args[k] != null).map(k => `${k} = ${String(args[k])}`).join(', ')
  return text([
    `Chemin : ${r.path}`,
    'Déposez le fichier avec :',
    `curl -sS -X PUT -H "Content-Type: ${mime}" --data-binary @"<chemin local du fichier>" "${r.signedUrl}"`,
    `Puis rappelez deposer_piece avec ${again}, nom_fichier = ${fileName} et chemin = ${r.path}.`,
  ].join('\n'))
}

/** Le fichier est bien arrivé dans le stockage : sa taille réelle, sinon null. */
export async function storedSize(ctx: OpsCtx, path: string): Promise<number | null> {
  const dir = path.slice(0, path.lastIndexOf('/')), name = path.slice(path.lastIndexOf('/') + 1)
  const { data } = await ctx.db.storage.from('documents').list(dir, { search: name })
  const file = (data ?? []).find(f => f.name === name)
  if (!file) return null
  const size = Number((file.metadata as { size?: number } | null)?.size)
  return Number.isFinite(size) && size > 0 ? size : 1
}

export const PIECES_TOOLS: Tool<OpsCtx>[] = [
  {
    name: 'pieces',
    description: 'Liste les pièces d\'un dossier et leur état (à déposer, en vérification, validée, refusée, non requise), et dit si le client est déjà invité (une pièce demandée lui part alors par email).',
    inputSchema: { type: 'object', properties: { dossier: DOSSIER }, required: ['dossier'], additionalProperties: false },
    writes: false,
    async run(ctx, args) {
      return text(await piecesText(ctx, await resolveDossier(ctx.db, str(args, 'dossier', { required: true }))))
    },
  },
  {
    name: 'demander_piece',
    description: 'Demande une pièce au client sur un dossier préparé par l\'équipe et encore en préparation. Si le client est déjà invité, un email de la plateforme part tout de suite (« une pièce de plus pour votre dossier », avec le lien vers son dossier) ; sinon l\'invitation la listera. Une pièce déjà attendue (la dernière liasse, par exemple) n\'est pas ajoutée deux fois : l\'email sert de relance. Confirmez avec la personne avant d\'appeler : l\'email part au client.',
    inputSchema: {
      type: 'object',
      properties: {
        dossier: DOSSIER, piece: PIECE,
        libelle: { type: 'string', description: 'Nom de la pièce, obligatoire pour piece = autre (ex. « Bail commercial »).' },
        motif: { type: 'string', description: 'Pourquoi on la demande, montré au client (facultatif, 300 caractères).' },
      },
      required: ['dossier', 'piece'], additionalProperties: false,
    },
    writes: true,
    async run(ctx, args) {
      const dossier = await resolveDossier(ctx.db, str(args, 'dossier', { required: true }))
      const kind = pieceKind(args)
      if (!dossier.assisted_at) return error(`${requestLabel(dossier)} a été déposé par le client : on ne peut y demander une pièce que sur un dossier préparé par l'équipe.`)
      const r = await requestPiece(ctx, dossier.id, { kind, label: str(args, 'libelle', { max: 120 }) || null, reason: str(args, 'motif', { max: 300 }) || null })
      return r.ok ? text(`${requestLabel(dossier)} : ${r.message}`) : error(r.message)
    },
  },
  {
    name: 'deposer_piece',
    description: 'Dépose à la place du client une pièce reçue par email (PDF, JPG ou PNG ; validée d\'office, au nom de la personne connectée dans le journal). Deux appels : sans chemin, renvoie une adresse de dépôt et la commande curl ; après le curl, rappelez avec chemin. Pièce du profil (liasse, Kbis, situation, relevés, statuts, prévisionnel) : rangée dans le profil de la société, elle sert à tous ses dossiers ; pour une liasse, annee = exercice (par défaut celui attendu par le dossier). Pièce propre au dossier (devis, plan de financement…) : elle doit avoir été demandée (demander_piece). N\'envoie rien au client.',
    inputSchema: {
      type: 'object',
      properties: {
        dossier: DOSSIER, piece: PIECE,
        nom_fichier: { type: 'string', description: 'Nom du fichier, avec son extension (.pdf, .jpg, .png).' },
        taille_octets: { type: 'number', description: 'Taille du fichier en octets (20 Mo max ; 5 Mo pour une image).' },
        annee: { type: 'number', description: 'Exercice d\'une liasse fiscale (ex. 2025).' },
        libelle: { type: 'string', description: 'Pour distinguer deux pièces de même nature demandées sur le dossier (ex. deux devis).' },
        chemin: { type: 'string', description: 'Second appel : chemin renvoyé par le premier.' },
      },
      required: ['dossier', 'piece', 'nom_fichier', 'taille_octets'], additionalProperties: false,
    },
    writes: true,
    async run(ctx, args) {
      const dossier = await resolveDossier(ctx.db, str(args, 'dossier', { required: true }))
      const kind = pieceKind(args)
      const fileName = str(args, 'nom_fichier', { required: true, max: 200 })
      const mimeType = mimeFromName(fileName)
      if (!mimeType) return error('Format non supporté : PDF, JPG ou PNG (l\'extension du nom de fichier fait foi).')
      const declared = Number(args.taille_octets)
      const path = str(args, 'chemin', { max: 400 })
      const size = path ? await storedSize(ctx, path) : declared
      if (path && size == null) return error('Fichier introuvable : lancez d\'abord la commande curl du premier appel.')
      if (!dossier.company_id) return error(`${requestLabel(dossier)} : dossier sans société.`)

      if (TEAM_PROFILE_KINDS.includes(kind)) {
        let year: number | null = null
        if (kind === 'liasse') {
          year = yearArg(args.annee)
          if (args.annee != null && year == null) return error('annee : un exercice sur 4 chiffres (ex. 2025).')
          if (year == null) {
            const request = await loadAssistedRequest(ctx.db, dossier.id)
            year = request ? (await loadDossierState(ctx.db, request)).checklist.required.find(r => r.kind === 'liasse')?.year ?? null : null
          }
          if (year == null) return error('Précisez annee : l\'exercice de la liasse (ex. 2025).')
        }
        const input = { companyId: dossier.company_id, kind, year, fileName, mimeType, size: size ?? declared }
        if (!path) return uploadText(await teamProfileUploadUrl(ctx, input), fileName, mimeType, { ...args, ...(year ? { annee: year } : {}) })
        const r = await attachTeamProfilePiece(ctx, { ...input, path, requestId: dossier.id })
        return r.ok ? text(`${requestLabel(dossier)} : ${r.message} Rangée dans le profil de la société.`) : error(r.message)
      }

      // Pièce propre au dossier : rattachée à la demande
      const wanted = str(args, 'libelle', { max: 120 }).toLowerCase()
      const asked = (await loadRequestPieces(ctx.db, dossier.id))
        .filter(p => !p.removed_at && p.kind === kind && (!wanted || (p.label ?? PIECE_INFO[kind].label).toLowerCase().includes(wanted)))
      if (asked.length === 0) return error(`${PIECE_INFO[kind].label} n'est pas demandée sur ${requestLabel(dossier)} : appelez d'abord demander_piece.`)
      if (asked.length > 1) return error(`Plusieurs pièces « ${PIECE_INFO[kind].label} » sur ce dossier : précisez libelle (${asked.map(p => p.label ?? PIECE_INFO[kind].label).join(' ; ')}).`)
      const input = { requestId: dossier.id, requestPieceId: asked[0].id, fileName, mimeType, size: size ?? declared }
      if (!path) return uploadText(await teamPieceUploadUrl(ctx, input), fileName, mimeType, args)
      const r = await attachTeamPiece(ctx, { ...input, path })
      return r.ok ? text(`${requestLabel(dossier)} : ${r.message}`) : error(r.message)
    },
  },
]
