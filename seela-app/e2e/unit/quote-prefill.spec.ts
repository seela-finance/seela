import { test, expect } from '@playwright/test'
import { assetLabelFromLines, parseQuoteField, quotePrefill, selectedAmount } from '../../lib/quote-prefill'
import { parseAssistedInput } from '../../lib/dossier'

const AI = {
  document_kind: 'devis',
  supplier: { name: 'Froid Équipement', address: '1 rue du Port, Marseille', siren: '111 222 333' },
  document_number: 'D-2412-087',
  document_date: '2026-12-09',
  client: { name: 'Brasserie du Port', siren: '812 445 901 00017', email: 'Contact@Brasserie.test' },
  items: [
    { description: 'Chambre froide positive 12 m³', quantity: 1, unit_price: 18400, total_price: 18400, equipment_type: null },
    { description: 'Cellule de refroidissement', quantity: 1, unit_price: 9650, total_price: 9650, equipment_type: null },
    { description: 'Ligne sans montant', quantity: 1, unit_price: null, total_price: null, equipment_type: null },
  ],
}

test('lecture du devis : SIREN du client (tiré du SIRET), email, matériel, lignes chiffrées cochées', () => {
  const p = quotePrefill(AI)
  expect(p.siren).toBe('812445901')
  expect(p.sirenNote).toBeNull()
  expect(p.email).toBe('contact@brasserie.test')
  expect(p.clientName).toBe('Brasserie du Port')
  expect(p.leaseBack).toBe(false)
  expect(p.lines.map(l => l.selected)).toEqual([true, true, false])
  expect(p.assetLabel).toBe('Chambre froide positive 12 m³, Cellule de refroidissement')
  expect(p.meta).toMatchObject({ supplier_name: 'Froid Équipement', document_number: 'D-2412-087', document_date: '2026-12-09' })
  expect(selectedAmount(p.lines)).toBe(28050)
})

test('lecture du devis : le SIREN du fournisseur n’est jamais pris pour celui du client', () => {
  const same = quotePrefill({ ...AI, client: { ...AI.client, siren: '111222333' } })
  expect(same.siren).toBeNull()
  expect(same.sirenNote).toBe('fournisseur')
  const none = quotePrefill({ ...AI, client: { name: 'Brasserie du Port', siren: null, email: null } })
  expect(none.siren).toBeNull()
  expect(none.sirenNote).toBe('absent')
  expect(none.clientName).toBe('Brasserie du Port')
})

test('lecture d’une facture : lease-back proposé', () => {
  expect(quotePrefill({ ...AI, document_kind: 'facture' }).leaseBack).toBe(true)
  expect(quotePrefill({ ...AI, document_kind: null }).leaseBack).toBe(false)
})

test('matériel résumé : trois lignes cochées au plus, puis « et N autres »', () => {
  const l = (description: string, selected = true) => ({ description, selected })
  expect(assetLabelFromLines([l('Four'), l('Pétrin', false)])).toBe('Four')
  expect(assetLabelFromLines([l('A'), l('B'), l('C'), l('D'), l('E')])).toBe('A, B, C et 2 autres')
  expect(assetLabelFromLines([l('A'), l('B'), l('C'), l('D')])).toBe('A, B, C et 1 autre')
  expect(assetLabelFromLines([l('Four', false)])).toBeNull()
})

test('champ « quote » relu côté serveur : types contrôlés, une ligne sans montant n’est jamais cochée', () => {
  const raw = JSON.stringify({
    lines: [
      { description: 'Four', quantity: 1, unit_price: 50000, total_price: 50000, equipment_type: 'inexistant', selected: true },
      { description: 'Pétrin', quantity: 1, unit_price: 9000, total_price: 9000, selected: false },
      { description: 'Ligne sans montant', total_price: null, selected: true },
      { description: '<b>Piège</b>', total_price: '999', selected: 'oui' },
    ],
    meta: { supplier_name: 'Bongard', document_date: 'hier', supplier_siren: '123' },
  })
  const q = parseQuoteField(raw)!
  expect(q.lines.map(l => l.selected)).toEqual([true, false, false, false])
  expect(q.lines[0].equipment_type).toBeNull()
  expect(q.lines[3].total_price).toBeNull()
  expect(q.meta).toMatchObject({ supplier_name: 'Bongard', document_date: null })
  expect(selectedAmount(q.lines)).toBe(50000)
  expect(parseQuoteField('pas du json')).toBeNull()
  expect(parseQuoteField(JSON.stringify({ lines: [] }))).toBeNull()
  expect(parseQuoteField(undefined)).toBeNull()
})

function form(extra: Record<string, string> = {}) {
  const f = new FormData()
  const base = { siren: '812445901', email: 'jean@brasserie.test', assetLabel: 'Chambre froide', amount: '1', durationMonths: '60', ...extra }
  for (const [k, v] of Object.entries(base)) f.set(k, v)
  return f
}

test('formulaire avec devis lu : le montant est celui des lignes cochées, pas celui saisi', () => {
  const quote = JSON.stringify({ lines: AI.items.map((i, n) => ({ ...i, selected: n === 0 })), meta: { supplier_name: 'Froid Équipement' } })
  const input = parseAssistedInput(form({ quote, amount: '999 999' }), [])
  expect(input.amount).toBe(18400)
  expect(input.quote?.lines).toHaveLength(3)
  expect(input.quote?.meta.supplier_name).toBe('Froid Équipement')
  // Aucune ligne chiffrée cochée : refus clair
  const none = JSON.stringify({ lines: AI.items.map(i => ({ ...i, selected: false })) })
  expect(() => parseAssistedInput(form({ quote: none }), [])).toThrow('Cochez au moins une ligne chiffrée du devis.')
  // Sans devis lu : le montant saisi
  expect(parseAssistedInput(form({ amount: '68 000' }), []).amount).toBe(68000)
  expect(parseAssistedInput(form({ amount: '68 000' }), []).quote).toBeNull()
})
