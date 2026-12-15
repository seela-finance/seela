// « Nouveau dossier » à partir du devis reçu (maquette validée par Louis le 15/12/2026) : Claude lit le devis,
// le formulaire se pré-remplit, l'équipe vérifie et crée. Logique sans dépendance serveur : testable.
import { parseDocumentMeta } from '@/lib/client-workflow'
import { parseAnalysis, type DraftLine, type DraftMeta } from '@/lib/draft-workflow'

export type QuoteLine = DraftLine

/** Ce que la lecture apporte au formulaire. */
export type QuotePrefill = {
  /** SIREN du client destinataire ; null s'il manque ou si c'est celui du fournisseur. */
  siren: string | null
  /** Pourquoi le SIREN reste vide : absent du devis, ou c'est celui du fournisseur. */
  sirenNote: 'absent' | 'fournisseur' | null
  clientName: string | null
  email: string | null
  assetLabel: string | null
  /** Une facture : le client revend un matériel qu'il possède. */
  leaseBack: boolean
  documentKind: 'devis' | 'facture' | null
  lines: QuoteLine[]
  meta: DraftMeta
}

const LABEL_MAX = 200

/** Matériel résumé à partir des lignes cochées : les trois premières, puis « et N autres ». */
export function assetLabelFromLines(lines: Pick<QuoteLine, 'description' | 'selected'>[]): string | null {
  const names = lines.filter(l => l.selected && l.description).map(l => l.description!.replace(/\s+/g, ' ').trim())
  if (names.length === 0) return null
  const shown = names.slice(0, 3).map(n => (n.length > 60 ? `${n.slice(0, 59)}…` : n))
  const rest = names.length - shown.length
  const label = `${shown.join(', ')}${rest > 0 ? ` et ${rest} autre${rest > 1 ? 's' : ''}` : ''}`
  return label.slice(0, LABEL_MAX)
}

const siren9 = (v: string | null) => {
  const d = (v ?? '').replace(/\D/g, '')
  return d.length === 9 || d.length === 14 ? d.slice(0, 9) : null
}

/** Réponse de l'IA → valeurs du formulaire. Le SIREN du fournisseur n'est jamais pris pour celui du client. */
export function quotePrefill(raw: unknown): QuotePrefill {
  const { lines, meta, documentKind, client } = parseAnalysis(raw)
  const clientSiren = siren9(client?.siren ?? null)
  const supplierSiren = siren9(meta.supplier_siren)
  const sameAsSupplier = clientSiren != null && clientSiren === supplierSiren
  return {
    siren: sameAsSupplier ? null : clientSiren,
    sirenNote: sameAsSupplier ? 'fournisseur' : clientSiren ? null : 'absent',
    clientName: client?.name ?? null,
    email: client?.email ?? null,
    assetLabel: assetLabelFromLines(lines),
    leaseBack: documentKind === 'facture',
    documentKind,
    lines,
    meta,
  }
}

/** Montant HT des lignes cochées (null sans ligne cochée chiffrée). */
export function selectedAmount(lines: Pick<QuoteLine, 'total_price' | 'selected'>[]): number | null {
  const picked = lines.filter(l => l.selected && l.total_price != null && l.total_price > 0)
  if (picked.length === 0) return null
  return Math.round(picked.reduce((s, l) => s + l.total_price!, 0) * 100) / 100
}

/**
 * Champ caché `quote` du formulaire (lignes cochées et références du devis), relu côté serveur : rien n'est repris
 * sans contrôle de type, une ligne sans montant n'est jamais cochée. null si absent ou sans ligne.
 */
export function parseQuoteField(raw: unknown): { lines: QuoteLine[]; meta: DraftMeta } | null {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 200_000) return null
  let body: { lines?: unknown; meta?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return null
  }
  const items = Array.isArray(body?.lines) ? body.lines : []
  const { lines } = parseAnalysis({ items })
  if (lines.length === 0) return null
  const picked = items.slice(0, lines.length).map(i => (i as { selected?: unknown } | null)?.selected === true)
  return {
    lines: lines.map((l, i) => ({ ...l, selected: picked[i] && l.total_price != null && l.total_price > 0 })),
    meta: parseDocumentMeta(body.meta),
  }
}
