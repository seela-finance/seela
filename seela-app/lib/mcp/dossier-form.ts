import { EXTRA_PIECES, isSituation, parseAmount, type Situation } from '@/lib/dossier'
import type { PieceKind } from '@/lib/pieces'
import { selectedAmount, type QuotePrefill } from '@/lib/quote-prefill'
import { matchPieceKind } from '@/lib/mcp/piece-match'
import { ArgError, str } from '@/lib/mcp/protocol'

// Paramètres de l'outil MCP `creer_dossier` → champs du formulaire « Nouveau dossier » de l'admin (mêmes contrôles :
// parseAssistedInput, lib/dossier.ts). Les valeurs données l'emportent sur celles lues dans le devis. Testable.

export type DossierDraft = {
  form: FormData
  /** Ce qu'il manque pour créer le dossier, en clair. */
  missing: string[]
  siren: string | null
  email: string | null
  contact: string | null
  assetLabel: string | null
  amount: number | null
  durationMonths: number | null
  situations: Situation[]
  extras: PieceKind[]
  otherLabel: string | null
  lines: QuotePrefill['lines']
}

const list = (args: Record<string, unknown>, key: string): unknown[] => {
  const v = args[key]
  if (v == null) return []
  if (!Array.isArray(v)) throw new ArgError(`${key} : une liste est attendue.`)
  return v
}

export function dossierDraft(args: Record<string, unknown>, prefill: QuotePrefill | null): DossierDraft {
  const siren = str(args, 'siren', { max: 20 }).replace(/\s+/g, '') || prefill?.siren || null
  const email = str(args, 'email', { max: 200 }).toLowerCase() || prefill?.email?.trim().toLowerCase() || null
  const contact = str(args, 'contact', { max: 120 }) || null
  const durationMonths = args.duree_mois == null ? null : Number(args.duree_mois)

  // Lignes du devis : celles retenues à la lecture, ou les numéros donnés
  let lines = prefill?.lines ?? []
  if (args.lignes != null) {
    if (!lines.length) throw new ArgError('lignes : aucun devis lu, donnez materiel et montant_ht.')
    const picked = new Set(list(args, 'lignes').map(Number))
    for (const n of picked) {
      if (!Number.isInteger(n) || n < 1 || n > lines.length) throw new ArgError(`lignes : numéros de 1 à ${lines.length}.`)
      if (!((lines[n - 1].total_price ?? 0) > 0)) throw new ArgError(`La ligne ${n} n'a pas de montant : elle ne peut pas être financée.`)
    }
    lines = lines.map((l, i) => ({ ...l, selected: picked.has(i + 1) }))
  }
  if (lines.length && args.montant_ht != null) throw new ArgError('montant_ht ne se donne pas avec un devis lu : le montant est celui des lignes retenues (paramètre lignes).')
  const amount = lines.length ? selectedAmount(lines) : args.montant_ht == null ? null : parseAmount(args.montant_ht)
  if (args.montant_ht != null && amount == null) throw new ArgError('montant_ht : un montant positif, 10 M€ au plus.')
  const assetLabel = str(args, 'materiel', { max: 200 }) || prefill?.assetLabel || null

  const asked = list(args, 'situations')
  const bad = asked.find(s => !isSituation(s))
  if (bad !== undefined) throw new ArgError(`Situation « ${String(bad)} » inconnue : lease_back, occasion, caution.`)
  // Une facture lue : le client revend un matériel qu'il possède, sauf si les situations sont données
  const situations = (args.situations == null && prefill?.leaseBack ? ['lease_back'] : asked) as Situation[]

  const extras = list(args, 'pieces_en_plus').map(p => {
    const kind = matchPieceKind(String(p))
    if (!kind || kind === 'autre' || !EXTRA_PIECES.includes(kind)) {
      throw new ArgError(`Pièce « ${String(p)} » : ${kind && kind !== 'autre' ? 'déjà prévue ou attendue d\'office' : 'non reconnue, utilisez piece_libre'}. Possibles : ${EXTRA_PIECES.filter(k => k !== 'autre').join(', ')}.`)
    }
    return kind
  })
  const otherLabel = str(args, 'piece_libre', { max: 120 }) || null

  const missing: string[] = []
  if (!siren) missing.push(prefill?.sirenNote === 'fournisseur' ? 'siren du client (le devis ne porte que celui du fournisseur)' : 'siren du client')
  if (!email) missing.push('email du contact')
  if (!assetLabel) missing.push('materiel')
  if (amount == null) missing.push(lines.length ? 'lignes (aucune ligne chiffrée retenue)' : 'montant_ht')
  if (durationMonths == null) missing.push('duree_mois (12 à 84)')

  const form = new FormData()
  const set = (k: string, v: string | number | null) => { if (v != null) form.set(k, String(v)) }
  set('siren', siren); set('email', email); set('contactName', contact); set('assetLabel', assetLabel); set('durationMonths', durationMonths)
  if (lines.length) form.set('quote', JSON.stringify({ lines, meta: prefill!.meta }))
  else set('amount', amount)
  situations.forEach(s => form.append('situations', s))
  extras.forEach(k => form.append('extras', k))
  set('otherLabel', otherLabel)
  form.set('attachKind', prefill?.documentKind === 'facture' && situations.includes('lease_back') ? 'facture_origine' : 'devis')
  return { form, missing, siren, email, contact, assetLabel, amount, durationMonths, situations, extras, otherLabel, lines }
}
