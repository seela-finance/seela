import { test, expect } from '@playwright/test'
import { parseAssistedInput } from '../../lib/dossier'
import { dossierDraft } from '../../lib/mcp/dossier-form'
import { quotePrefill } from '../../lib/quote-prefill'

const quote = (over: Record<string, unknown> = {}) => quotePrefill({
  document_kind: 'devis',
  supplier: { name: 'Fours SA', siren: '552100554' },
  document_number: 'D-1',
  client: { name: 'Boulangerie Test', siren: '732829320', email: 'Contact@Boulangerie.fr' },
  items: [
    { description: 'Four à sole', quantity: 1, unit_price: 20000, total_price: 20000 },
    { description: 'Pétrin', quantity: 2, unit_price: 4000, total_price: 8000 },
    { description: 'Option', quantity: 1, unit_price: null, total_price: null },
  ],
  ...over,
})

test.describe('MCP : creer_dossier → formulaire de l’admin', () => {
  test('à la main : mêmes contrôles que le formulaire', () => {
    const d = dossierDraft({ siren: '732 829 320', email: 'A@B.fr', contact: 'Léa Martin', materiel: 'Four', montant_ht: 12000.5, duree_mois: 48, situations: ['occasion'], pieces_en_plus: ['Kbis', 'relevés bancaires'], piece_libre: 'Bail' }, null)
    expect(d.missing).toEqual([])
    const input = parseAssistedInput(d.form, [])
    expect(input).toMatchObject({ siren: '732829320', email: 'a@b.fr', contactName: 'Léa Martin', assetLabel: 'Four', amount: 12000.5, durationMonths: 48, situations: ['occasion'], quote: null, hubspotDealId: null })
    expect(input.extras.map(e => e.label ?? e.kind)).toEqual(['kbis', 'releves', 'Bail'])
  })

  test('avec un devis : client, matériel et montant repris, durée jamais supposée', () => {
    const d = dossierDraft({}, quote())
    expect(d).toMatchObject({ siren: '732829320', email: 'contact@boulangerie.fr', amount: 28000 })
    expect(d.missing).toEqual(['duree_mois (12 à 84)'])
    expect(parseAssistedInput(dossierDraft({ duree_mois: 60 }, quote()).form, []).amount).toBe(28000)
  })

  test('lignes choisies : le montant suit, une ligne sans prix est refusée', () => {
    const d = dossierDraft({ duree_mois: 36, lignes: [2] }, quote())
    expect(d.amount).toBe(8000)
    expect(parseAssistedInput(d.form, []).quote!.lines.map(l => l.selected)).toEqual([false, true, false])
    expect(() => dossierDraft({ lignes: [3] }, quote())).toThrow('pas de montant')
    expect(() => dossierDraft({ lignes: [4] }, quote())).toThrow('1 à 3')
    expect(() => dossierDraft({ montant_ht: 5000 }, quote())).toThrow('lignes retenues')
  })

  test('SIREN du fournisseur jamais pris pour celui du client', () => {
    const d = dossierDraft({ duree_mois: 48 }, quote({ client: { name: 'X', siren: '552100554', email: null } }))
    expect(d.siren).toBeNull()
    expect(d.missing.join()).toContain('fournisseur')
  })

  test('facture : lease-back et facture d’origine, sauf situations données', () => {
    const d = dossierDraft({ duree_mois: 48 }, quote({ document_kind: 'facture' }))
    expect(d.situations).toEqual(['lease_back'])
    expect(d.form.get('attachKind')).toBe('facture_origine')
    const other = dossierDraft({ duree_mois: 48, situations: [] }, quote({ document_kind: 'facture' }))
    expect(other.situations).toEqual([])
    expect(other.form.get('attachKind')).toBe('devis')
  })

  test('rien de donné : tout ce qui manque est nommé ; valeurs inconnues refusées', () => {
    expect(dossierDraft({}, null).missing).toHaveLength(5)
    expect(() => dossierDraft({ situations: ['crédit'] }, null)).toThrow('inconnue')
    expect(() => dossierDraft({ pieces_en_plus: ['bon de commande'] }, null)).toThrow('piece_libre')
    expect(() => dossierDraft({ montant_ht: -1 }, null)).toThrow('positif')
  })
})
