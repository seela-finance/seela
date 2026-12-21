import { PIECE_INFO, PIECE_KINDS, type PieceKind } from '@/lib/pieces'

// Reconnaît une pièce nommée en langage courant (« liasse », « Kbis », « relevés bancaires ») pour les outils MCP.
// Seules les pièces du dossier : la pièce d'identité et le RIB du contrat restent dans l'espace du client.

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'_-]/g, ' ').replace(/\s+/g, ' ').trim()

const ALIASES: Record<string, PieceKind> = {
  'liasse fiscale': 'liasse', bilan: 'liasse', bilans: 'liasse', comptes: 'liasse', 'comptes annuels': 'liasse', 'derniers comptes': 'liasse',
  'extrait kbis': 'kbis', 'k bis': 'kbis',
  'releves bancaires': 'releves', 'releves de compte': 'releves', releve: 'releves', 'releves bancaire': 'releves',
  'situation comptable': 'situation', 'situation intermediaire': 'situation',
  'business plan': 'previsionnel', bp: 'previsionnel', prevision: 'previsionnel',
  'pro forma': 'devis', proforma: 'devis', facture: 'devis',
  cv: 'cv_dirigeant', 'plan de financement': 'plan_financement',
  'facture d origine': 'facture_origine', expertise: 'facture_origine',
  gages: 'inscriptions', nantissements: 'inscriptions', 'etat des inscriptions': 'inscriptions',
  'numeros de serie': 'photos',
}

export const MCP_PIECE_KINDS: PieceKind[] = PIECE_KINDS.filter(k => PIECE_INFO[k].phase === 'dossier')

/** La nature de pièce désignée, ou null. « autre » s'écrit tel quel (avec un libellé à part). */
export function matchPieceKind(input: string): PieceKind | null {
  const q = norm(input)
  if (!q) return null
  const byKind = MCP_PIECE_KINDS.find(k => norm(k) === q)
  if (byKind) return byKind
  if (ALIASES[q] && MCP_PIECE_KINDS.includes(ALIASES[q])) return ALIASES[q]
  const byLabel = MCP_PIECE_KINDS.filter(k => k !== 'autre' && norm(PIECE_INFO[k].label).startsWith(q))
  if (byLabel.length === 1) return byLabel[0]
  // « liasse fiscale 2025 », « le kbis » : un alias ou une nature contenu dans le texte, s'il n'y en a qu'un
  const words = ` ${q} `
  const found = new Set<PieceKind>()
  for (const [alias, kind] of Object.entries(ALIASES)) if (words.includes(` ${alias} `)) found.add(kind)
  for (const k of MCP_PIECE_KINDS) if (k !== 'autre' && words.includes(` ${norm(k)} `)) found.add(k)
  return found.size === 1 ? [...found][0] : null
}

/** Liste lisible des pièces qu'on peut demander, pour un message d'erreur. */
export const PIECE_CHOICES = MCP_PIECE_KINDS.map(k => `${k} (${PIECE_INFO[k].label})`).join(', ')

/** Type du fichier d'après son nom : PDF, JPG ou PNG, sinon null. */
export function mimeFromName(name: string): string | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  if (ext === 'pdf') return 'application/pdf'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'png') return 'image/png'
  return null
}

/** Exercice d'une liasse : 4 chiffres, ou null. */
export function yearArg(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v.trim()) : typeof v === 'number' ? v : NaN
  return Number.isInteger(n) && n >= 1990 && n <= 2100 ? n : null
}
