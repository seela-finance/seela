import { test, expect } from '@playwright/test'
import {
  assertCanAdd, dossierTotal, keptQuotes, linesByQuote, MAX_QUOTES, nextPosition, parseExcludeReason, primaryMeta, primaryQuote, QuoteError,
  quoteLabel, quotePathAllowed, quotesEditable, quoteTotal, reselectedLineIds, suppliersOf, type RequestQuote,
} from '../../lib/request-quotes'

const quote = (id: string, over: Partial<RequestQuote> = {}): RequestQuote => ({
  id, request_id: 'r1', position: 0, document_path: null, company_document_id: null, document_type: 'devis',
  supplier_name: null, supplier_address: null, supplier_siren: null, document_number: null, document_date: null,
  excluded_at: null, excluded_reason: null, created_at: '2026-12-16T10:00:00Z', ...over,
})

// Cas L'Appart Fitness : deux devis, dont une ligne de maintenance décochée
const TECHNO = quote('q1', { supplier_name: 'Technogym France', document_number: 'DV-24117', position: 0 })
const ELEIKO = quote('q2', { supplier_name: 'Eleiko Sport', document_number: '2026-0881', position: 1 })
const LINES = [
  { id: 'l1', quote_id: 'q1', total_price: 27000, selected: true },
  { id: 'l2', quote_id: 'q1', total_price: '11400', selected: true },
  { id: 'l3', quote_id: 'q1', total_price: 2100, selected: false },
  { id: 'l4', quote_id: 'q2', total_price: 9850, selected: true },
]

test('montant du dossier : lignes cochées des devis retenus, PostgREST en texte compris', () => {
  expect(dossierTotal([TECHNO, ELEIKO], LINES)).toBe(48250)
  expect(quoteTotal(TECHNO, LINES)).toBe(38400)
  expect(quoteTotal(ELEIKO, LINES)).toBe(9850)
  // Un devis écarté ne compte plus, même si ses lignes étaient restées cochées
  const excluded = { ...ELEIKO, excluded_at: '2026-12-17T09:00:00Z' }
  expect(dossierTotal([TECHNO, excluded], LINES)).toBe(38400)
  expect(quoteTotal(excluded, LINES)).toBe(0)
  // Ligne d'un ancien dossier, sans devis : elle compte
  expect(dossierTotal([], [{ quote_id: null, total_price: 50000, selected: true }])).toBe(50000)
  expect(dossierTotal([TECHNO], [{ quote_id: 'q1', total_price: 0.1, selected: true }, { quote_id: 'q1', total_price: 0.2, selected: true }])).toBe(0.3)
})

test('devis principal : le premier retenu dans l’ordre du dossier ; ses références vont sur le dossier', () => {
  expect(primaryQuote([ELEIKO, TECHNO])?.id).toBe('q1')
  expect(primaryQuote([{ ...TECHNO, excluded_at: '2026-12-17T09:00:00Z' }, ELEIKO])?.id).toBe('q2')
  expect(primaryQuote([{ ...TECHNO, excluded_at: 'x' }])).toBeNull()
  expect(primaryMeta(TECHNO)).toMatchObject({ supplier_name: 'Technogym France', document_number: 'DV-24117' })
  expect(primaryMeta(null)).toEqual({ supplier_name: null, supplier_address: null, supplier_siren: null, document_number: null, document_date: null })
  expect(keptQuotes([ELEIKO, { ...TECHNO, excluded_at: 'x' }]).map(q => q.id)).toEqual(['q2'])
})

test('libellés et fournisseurs : un par devis retenu, sans doublon', () => {
  expect(quoteLabel(TECHNO)).toBe('Devis n° DV-24117 · Technogym France')
  expect(quoteLabel(quote('q', { document_type: 'facture' }))).toBe('Facture')
  const same = quote('q3', { supplier_name: 'technogym france', position: 2 })
  expect(suppliersOf([TECHNO, ELEIKO, same])).toEqual(['Technogym France', 'Eleiko Sport'])
  expect(suppliersOf([TECHNO, { ...ELEIKO, excluded_at: 'x' }])).toEqual(['Technogym France'])
})

test('lignes rangées sous leur devis ; une ligne sans devis connu va au premier', () => {
  const groups = linesByQuote([ELEIKO, TECHNO], [...LINES, { id: 'l5', quote_id: null, total_price: 10, selected: true }])
  expect(groups.map(g => [g.quote.id, g.lines.map(l => l.id)])).toEqual([['q1', ['l1', 'l2', 'l3', 'l5']], ['q2', ['l4']]])
})

test('ajout d’un devis : dix au plus, un seul type par dossier, position à la suite', () => {
  expect(nextPosition([])).toBe(0)
  expect(nextPosition([TECHNO, ELEIKO])).toBe(2)
  expect(() => assertCanAdd([TECHNO], 'devis')).not.toThrow()
  expect(() => assertCanAdd([TECHNO], 'facture')).toThrow(QuoteError)
  expect(() => assertCanAdd([quote('f', { document_type: 'facture' })], 'devis')).toThrow(/dossier à part/)
  const full = Array.from({ length: MAX_QUOTES }, (_, i) => quote(`q${i}`, { position: i }))
  expect(() => assertCanAdd(full, 'devis')).toThrow(/Dix devis au plus/)
})

test('devis modifiables : en préparation, ou transmis tant qu’aucune offre n’est choisie', () => {
  expect(quotesEditable('draft', [])).toBe(true)
  expect(quotesEditable('submitted', [])).toBe(true)
  expect(quotesEditable('offers_available', [{ status: 'indicative', selected: false }, { status: 'refused' }])).toBe(true)
  expect(quotesEditable('no_match', [])).toBe(true)
  expect(quotesEditable('offers_available', [{ status: 'client_confirmed', selected: true }])).toBe(false)
  expect(quotesEditable('offers_available', [{ status: 'indicative', selected: true }])).toBe(false)
  for (const s of ['offer_selected', 'counter_offer', 'seela_validated', 'leaser_confirmed', 'active', 'refused']) expect(quotesEditable(s, [])).toBe(false)
})

test('réintégrer un devis recoche ses lignes chiffrées ; écarter exige un motif', () => {
  const lines = [...LINES, { id: 'l6', quote_id: 'q2', total_price: null, selected: false }, { id: 'l7', quote_id: 'q2', total_price: 0, selected: false }]
  expect(reselectedLineIds(lines, 'q2')).toEqual(['l4'])
  expect(parseExcludeReason('  Matériel d’occasion sans facture  ')).toBe('Matériel d’occasion sans facture')
  expect(() => parseExcludeReason('')).toThrow(/pourquoi/)
  expect(() => parseExcludeReason(null)).toThrow(QuoteError)
})

test('fichier d’un devis : seulement chez son propriétaire, sa société ou le dossier', () => {
  const owner = { userId: 'u1', companyId: 'c1', requestId: 'r1' }
  expect(quotePathAllowed('u1/123.pdf', owner)).toBe(true)
  expect(quotePathAllowed('companies/c1/pieces/devis-1.pdf', owner)).toBe(true)
  expect(quotePathAllowed('quotes/r1/1-devis.pdf', owner)).toBe(true)
  expect(quotePathAllowed('u2/123.pdf', owner)).toBe(false)
  expect(quotePathAllowed('quotes/r2/1.pdf', owner)).toBe(false)
  expect(quotePathAllowed('u1/../u2/1.pdf', owner)).toBe(false)
  expect(quotePathAllowed('u1%2F..%2Fu2/1.pdf', owner)).toBe(false)
  expect(quotePathAllowed(null, owner)).toBe(false)
  // Dossier préparé par l'équipe, sans compte client
  expect(quotePathAllowed('u1/1.pdf', { userId: null, companyId: 'c1', requestId: 'r1' })).toBe(false)
})
