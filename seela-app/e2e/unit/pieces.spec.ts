import { test, expect } from '@playwright/test'
import {
  isAcceptedPiecePath, isYoungCompany, missingForTransmission, pieceFolder, pieceChecklist, pieceLabels, pieceNotice, pieceProgress, piecesToDo,
  pieceValidUntil, requiredPieces, requiredSlots, sensitiveDocsToPurge, type PieceDoc,
} from '../../lib/pieces'

const NOV = new Date('2026-11-24T10:00:00Z')
const MARCH = new Date('2026-03-10T10:00:00Z')
const OLD = { creation_year: 2015 }
const YOUNG = { creation_year: 2026 }

const doc = (kind: string, status: string, over: Partial<PieceDoc> = {}): PieceDoc => ({
  id: `${kind}-${status}-${over.created_at ?? '1'}`, kind, status, path: `u/pieces/${kind}.pdf`, file_name: `${kind}.pdf`,
  review_note: null, created_at: over.created_at ?? '2026-11-01T00:00:00Z', reviewed_at: null, deleted_at: null, ...over,
})

const keys = (rows: { key: string; status: string }[]) => rows.map(r => [r.key, r.status])

test('pièces attendues : Kbis, statuts, deux liasses, situation passé le 30 juin, relevés ; prévisionnel pour une jeune société', () => {
  expect(requiredSlots(OLD, 'dossier', MARCH).map(s => s.key)).toEqual(['kbis', 'statuts', 'liasse-2025', 'liasse-2024', 'releves'])
  expect(requiredSlots(OLD, 'dossier', NOV).map(s => s.key)).toEqual(['kbis', 'statuts', 'liasse-2025', 'liasse-2024', 'situation', 'releves'])
  expect(requiredSlots(YOUNG, 'dossier', NOV).map(s => s.key)).toEqual(['kbis', 'statuts', 'previsionnel', 'releves'])
  // Créée en 2024 : liasses 2025 et 2024, jamais un exercice antérieur à la création
  expect(requiredSlots({ creation_year: 2024 }, 'dossier', NOV).map(s => s.key)).toEqual(['kbis', 'statuts', 'liasse-2025', 'liasse-2024', 'situation', 'releves'])
  expect(requiredSlots({ creation_year: 2024 }, 'dossier', new Date('2027-11-01T00:00:00Z')).map(s => s.key)).toContain('liasse-2025')
  expect(requiredPieces(OLD, 'dossier', NOV)).toEqual(['kbis', 'statuts', 'liasse', 'situation', 'releves'])
  expect(requiredPieces(OLD, 'contrat', NOV)).toEqual(['identite', 'rib'])
  expect(isYoungCompany({ creation_year: null }, NOV)).toBe(false)
})

test('liasses : chacune va à son exercice ; un ancien dépôt sans exercice prend le plus récent', () => {
  const rows = pieceChecklist(OLD, [doc('liasse', 'validee', { period_end: '2024-12-31' }), doc('liasse', 'validee', { created_at: '2026-10-01T00:00:00Z' })], 'dossier', NOV)
  expect(rows.filter(r => r.kind === 'liasse').map(r => [r.label, r.status])).toEqual([['Liasse fiscale 2025', 'validee'], ['Liasse fiscale 2024', 'validee']])
  const one = pieceChecklist(OLD, [doc('liasse', 'validee')], 'dossier', NOV).filter(r => r.kind === 'liasse')
  expect(keys(one)).toEqual([['liasse-2025', 'validee'], ['liasse-2024', 'a_deposer']])
})

test('fraîcheur : un Kbis validé périme 3 mois après sa date, des relevés aussi, des statuts jamais', () => {
  const docs = [
    doc('kbis', 'validee', { period_end: '2026-07-01' }),
    doc('releves', 'validee', { period_end: '2026-10-31' }),
    doc('statuts', 'validee', { created_at: '2015-01-01T00:00:00Z' }),
  ]
  const rows = pieceChecklist(OLD, docs, 'dossier', NOV)
  const kbis = rows.find(r => r.kind === 'kbis')!
  expect([kbis.status, kbis.validUntil]).toEqual(['a_mettre_a_jour', '2026-10-01'])
  expect(rows.find(r => r.kind === 'releves')).toMatchObject({ status: 'validee', validUntil: '2027-01-31' })
  expect(rows.find(r => r.kind === 'statuts')).toMatchObject({ status: 'validee', validUntil: null })
  expect(pieceValidUntil(doc('kbis', 'validee', { created_at: '2026-11-01T10:00:00Z' }))).toBe('2027-02-01')
  expect(pieceValidUntil(doc('kbis', 'validee', { valid_until: '2026-12-01' }))).toBe('2026-12-01')
  expect(piecesToDo(rows).map(r => r.key)).toEqual(['kbis', 'liasse-2025', 'liasse-2024', 'situation'])
})

test('checklist : dernier dépôt par nature, un refus rouvre la pièce, une dispense compte comme fournie', () => {
  const docs = [
    doc('kbis', 'refusee', { created_at: '2026-11-01T00:00:00Z', review_note: 'Périmé' }),
    doc('kbis', 'en_verification', { created_at: '2026-11-02T00:00:00Z' }),
    doc('statuts', 'validee'),
    doc('liasse', 'validee', { period_end: '2025-12-31' }),
    doc('liasse', 'dispensee', { path: null, period_end: '2024-12-31' }),
    doc('situation', 'dispensee', { path: null }),
    doc('releves', 'validee'),
  ]
  const rows = pieceChecklist(OLD, docs, 'dossier', NOV)
  expect(keys(rows)).toEqual([['kbis', 'en_verification'], ['statuts', 'validee'], ['liasse-2025', 'validee'], ['liasse-2024', 'dispensee'], ['situation', 'dispensee'], ['releves', 'validee']])
  expect(missingForTransmission(OLD, docs, NOV).map(r => r.key)).toEqual(['kbis'])
  expect(pieceProgress(OLD, docs, 'dossier', NOV)).toEqual({ done: 5, total: 6 })
  expect(pieceLabels(missingForTransmission(OLD, [], NOV))).toBe('Extrait Kbis, Statuts signés, Liasse fiscale 2025, Liasse fiscale 2024, Situation comptable intermédiaire, Relevés des 3 derniers mois')
})

test('transmission : un fichier effacé ne compte plus ; la lecture de Claude s’affiche tant que l’équipe n’a pas tranché', () => {
  expect(missingForTransmission(OLD, [doc('kbis', 'validee', { deleted_at: '2026-11-20T00:00:00Z' })], MARCH).map(r => r.key)).toContain('kbis')
  const check = { kind_ok: false, company_ok: true, period_ok: null, summary: 'Liasse 2023', issues: ['Ce fichier ressemble à la liasse 2023.'], suggested_note: 'x' }
  expect(pieceNotice(doc('liasse', 'en_verification', { ai_check: check }))).toBe('Ce fichier ressemble à la liasse 2023.')
  expect(pieceNotice(doc('liasse', 'validee', { ai_check: check }))).toBeNull()
  expect(pieceNotice(doc('liasse', 'en_verification', { ai_check: { ...check, issues: [] } }))).toBeNull()
})

test('purge : pièces sensibles 30 jours après la décision du financeur, jamais tant qu’un dossier est en cours', () => {
  const co = () => 'c1'
  const docs = [doc('identite', 'validee'), doc('rib', 'validee'), doc('kbis', 'validee')]
  const decidedLongAgo = [{ company_id: 'c1', status: 'leaser_confirmed', updated_at: '2026-10-01T00:00:00Z' }]
  expect(sensitiveDocsToPurge(docs, co, decidedLongAgo, NOV).map(d => d.kind)).toEqual(['identite', 'rib'])
  const decidedRecently = [{ company_id: 'c1', status: 'refused', updated_at: '2026-11-10T00:00:00Z' }]
  expect(sensitiveDocsToPurge(docs, co, decidedRecently, NOV)).toEqual([])
  const stillOpen = [...decidedLongAgo, { company_id: 'c1', status: 'submitted', updated_at: '2026-11-20T00:00:00Z' }]
  expect(sensitiveDocsToPurge(docs, co, stillOpen, NOV)).toEqual([])
  expect(sensitiveDocsToPurge(docs, co, [], NOV)).toEqual([])
})

test('une nouvelle pièce se range sous la société ; les anciens dépôts personnels restent acceptés', () => {
  const owner = { userId: 'u1', companyId: 'c1' }
  expect(pieceFolder('c1')).toBe('companies/c1/pieces/')
  expect(isAcceptedPiecePath('companies/c1/pieces/kbis-1-a.pdf', owner)).toBe(true)
  expect(isAcceptedPiecePath('u1/pieces/kbis-1-a.pdf', owner)).toBe(true)
  expect(isAcceptedPiecePath('companies/c2/pieces/kbis-1-a.pdf', owner)).toBe(false)
  expect(isAcceptedPiecePath('u2/pieces/kbis.pdf', owner)).toBe(false)
  expect(isAcceptedPiecePath('companies/c1/pieces/../../c2/pieces/a.pdf', owner)).toBe(false)
  expect(isAcceptedPiecePath(null, owner)).toBe(false)
})
