import { test, expect } from '@playwright/test'
import {
  isAcceptedPiecePath, isYoungCompany, missingForTransmission, pieceFolder, pieceChecklist, pieceLabels, pieceNotice, pieceProgress, piecesToDo,
  bonusSlots, latestLiasseYear, pieceValidUntil, requiredPieces, requiredSlots, sensitiveDocsToPurge, teamProfilePiece, TEAM_PROFILE_KINDS, type PieceDoc,
} from '../../lib/pieces'

const NOV = new Date('2026-11-24T10:00:00Z')
const MARCH = new Date('2026-03-10T10:00:00Z')
const OLD = { creation_year: 2015 }
const YOUNG = { creation_year: 2026 }

const doc = (kind: string, status: string, over: Partial<PieceDoc> = {}): PieceDoc => ({
  id: `${kind}-${status}-${over.created_at ?? '1'}`, kind, status, path: `u/pieces/${kind}.pdf`, file_name: `${kind}.pdf`,
  review_note: null, created_at: over.created_at ?? '2026-11-01T00:00:00Z', reviewed_at: null, deleted_at: null, ...over,
})

const tiers = (rows: { key: string; tier: string; status: string }[]) => rows.map(r => [r.key, r.tier, r.status])

test('nécessaire : la dernière liasse (prévisionnel pour une jeune société) ; en plus : situation, relevés, liasse précédente', () => {
  expect(requiredSlots(OLD, 'dossier', NOV).map(s => s.key)).toEqual(['liasse-2025'])
  expect(bonusSlots(OLD, NOV).map(s => s.key)).toEqual(['situation', 'releves', 'liasse-2024'])
  expect(requiredSlots(YOUNG, 'dossier', NOV).map(s => s.key)).toEqual(['previsionnel'])
  expect(bonusSlots(YOUNG, NOV).map(s => s.key)).toEqual(['releves'])
  // Créée en 2025, en mars 2027 : la dernière liasse est 2025, il n'y a pas de liasse 2024 à demander
  expect(requiredSlots({ creation_year: 2025 }, 'dossier', new Date('2027-03-01T00:00:00Z')).map(s => s.key)).toEqual(['liasse-2025'])
  expect(bonusSlots({ creation_year: 2025 }, new Date('2027-03-01T00:00:00Z')).map(s => s.key)).toEqual(['situation', 'releves'])
  expect(requiredPieces(OLD, 'dossier', NOV)).toEqual(['liasse'])
  expect(requiredPieces(OLD, 'contrat', NOV)).toEqual(['identite', 'rib'])
  expect(isYoungCompany({ creation_year: null }, NOV)).toBe(false)
})

test('de janvier à avril, la dernière liasse est celle de l’avant-dernier exercice, sauf si la plus récente est déjà déposée', () => {
  expect(latestLiasseYear([], MARCH)).toBe(2024)
  expect(latestLiasseYear([doc('liasse', 'en_verification', { period_end: '2025-12-31' })], MARCH)).toBe(2025)
  expect(latestLiasseYear([], NOV)).toBe(2025)
  expect(requiredSlots(OLD, 'dossier', MARCH, [doc('liasse', 'validee', { period_end: '2025-12-31' })]).map(s => s.key)).toEqual(['liasse-2025'])
})

test('liasses : chacune va à son exercice ; un ancien dépôt sans exercice prend la plus récente', () => {
  const rows = pieceChecklist(OLD, [doc('liasse', 'validee', { period_end: '2024-12-31' }), doc('liasse', 'validee', { created_at: '2026-10-01T00:00:00Z' })], 'dossier', NOV)
  expect(rows.filter(r => r.kind === 'liasse').map(r => [r.label, r.tier, r.status])).toEqual([['Liasse fiscale 2025', 'requis', 'validee'], ['Liasse fiscale 2024', 'bonus', 'validee']])
  const one = pieceChecklist(OLD, [doc('liasse', 'validee')], 'dossier', NOV).filter(r => r.kind === 'liasse')
  expect(tiers(one)).toEqual([['liasse-2025', 'requis', 'validee'], ['liasse-2024', 'bonus', 'a_deposer']])
})

test('Kbis et statuts ne sont plus demandés ; déjà déposés, ils restent visibles hors liste', () => {
  const rows = pieceChecklist(OLD, [doc('kbis', 'validee'), doc('statuts', 'en_verification')], 'dossier', NOV)
  expect(tiers(rows)).toEqual([
    ['liasse-2025', 'requis', 'a_deposer'], ['situation', 'bonus', 'a_deposer'], ['releves', 'bonus', 'a_deposer'], ['liasse-2024', 'bonus', 'a_deposer'],
    ['kbis', 'autre', 'validee'], ['statuts', 'autre', 'en_verification'],
  ])
})

test('fraîcheur : des relevés validés périment 3 mois après leur date, une situation 6 mois', () => {
  const docs = [doc('releves', 'validee', { period_end: '2026-07-31' }), doc('situation', 'validee', { period_end: '2026-06-30' }), doc('liasse', 'validee', { period_end: '2025-12-31' })]
  const rows = pieceChecklist(OLD, docs, 'dossier', NOV)
  expect(rows.find(r => r.kind === 'releves')).toMatchObject({ status: 'a_mettre_a_jour', validUntil: '2026-10-31' })
  expect(rows.find(r => r.kind === 'situation')).toMatchObject({ status: 'validee', validUntil: '2026-12-30' })
  expect(rows.find(r => r.key === 'liasse-2025')).toMatchObject({ status: 'validee', validUntil: null })
  expect(pieceValidUntil(doc('kbis', 'validee', { created_at: '2026-11-01T10:00:00Z' }))).toBe('2027-02-01')
  expect(pieceValidUntil(doc('kbis', 'validee', { valid_until: '2026-12-01' }))).toBe('2026-12-01')
  expect(piecesToDo(rows).map(r => r.key)).toEqual(['releves', 'liasse-2024'])
})

test('transmission et jauge : seule la pièce nécessaire compte ; un refus la rouvre, une dispense compte comme fournie', () => {
  expect(missingForTransmission(OLD, [], NOV).map(r => r.key)).toEqual(['liasse-2025'])
  expect(pieceProgress(OLD, [], 'dossier', NOV)).toEqual({ done: 0, total: 1 })
  const refused = [doc('liasse', 'refusee', { period_end: '2025-12-31', review_note: 'Illisible' })]
  expect(missingForTransmission(OLD, refused, NOV).map(r => r.status)).toEqual(['refusee'])
  const ok = [doc('liasse', 'validee', { period_end: '2025-12-31' })]
  expect(missingForTransmission(OLD, ok, NOV)).toEqual([])
  expect(pieceProgress(OLD, ok, 'dossier', NOV)).toEqual({ done: 1, total: 1 })
  expect(missingForTransmission(OLD, [doc('liasse', 'dispensee', { path: null, period_end: '2025-12-31' })], NOV)).toEqual([])
  expect(pieceLabels(missingForTransmission(OLD, [], NOV))).toBe('Liasse fiscale 2025')
})

test('transmission : un fichier effacé ne compte plus ; la lecture de Claude s’affiche tant que l’équipe n’a pas tranché', () => {
  expect(missingForTransmission(OLD, [doc('liasse', 'validee', { period_end: '2025-12-31', deleted_at: '2026-11-20T00:00:00Z' })], NOV).map(r => r.key)).toEqual(['liasse-2025'])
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

test('pièce du profil déposée par l’équipe : seulement les pièces du profil, une liasse avec un exercice clos', () => {
  expect(TEAM_PROFILE_KINDS).toEqual(['kbis', 'liasse', 'situation', 'statuts', 'previsionnel', 'releves'])
  expect(teamProfilePiece('situation', null, NOV)).toEqual({ kind: 'situation', year: null, periodEnd: null })
  // L'exercice ne sert qu'à la liasse
  expect(teamProfilePiece('previsionnel', 2024, NOV)).toEqual({ kind: 'previsionnel', year: null, periodEnd: null })
  expect(teamProfilePiece('liasse', 2025, NOV)).toEqual({ kind: 'liasse', year: 2025, periodEnd: '2025-12-31' })
  expect(teamProfilePiece('liasse', '2024', NOV)).toEqual({ kind: 'liasse', year: 2024, periodEnd: '2024-12-31' })
  // Exercice en cours, absent ou farfelu : refusé
  expect(teamProfilePiece('liasse', 2026, NOV)).toBeNull()
  expect(teamProfilePiece('liasse', null, NOV)).toBeNull()
  expect(teamProfilePiece('liasse', 1890, NOV)).toBeNull()
  // Pièces du contrat ou propres à un dossier : jamais par ce chemin
  expect(teamProfilePiece('rib', null, NOV)).toBeNull()
  expect(teamProfilePiece('identite', null, NOV)).toBeNull()
  expect(teamProfilePiece('devis', null, NOV)).toBeNull()
  expect(teamProfilePiece('inconnue', null, NOV)).toBeNull()
})
