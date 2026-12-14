import { test, expect } from '@playwright/test'
import { pieceChecklist, type PieceDoc } from '../../lib/pieces'
import { ActivityError, parseActivity, parseCriteria, profileState } from '../../lib/profile'
import { toPieceReading } from '../../lib/piece-reading'

const NOV = new Date('2026-11-24T10:00:00Z')
const OLD = { creation_year: 2015 }
const doc = (kind: string, status: string, over: Partial<PieceDoc> = {}): PieceDoc => ({
  id: `${kind}-${over.period_end ?? ''}`, kind, status, path: 'p', file_name: 'f.pdf', review_note: null,
  created_at: '2026-11-01T00:00:00Z', reviewed_at: null, deleted_at: null, ...over,
})
const all = (status = 'validee') => [
  doc('kbis', status), doc('statuts', status), doc('liasse', status, { period_end: '2025-12-31' }),
  doc('liasse', status, { period_end: '2024-12-31' }), doc('situation', status), doc('releves', status),
]
const form = (o: Record<string, string | string[]>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x)
  return f
}

test('étapes : à compléter, complet, analysé, critères ; une pièce périmée ramène à l’étape 1', () => {
  const none = profileState(pieceChecklist(OLD, [], 'dossier', NOV), null)
  expect([none.step, none.done, none.total, none.toDo.length, none.minutes]).toEqual([1, 0, 6, 6, 12])
  const complete = pieceChecklist(OLD, all(), 'dossier', NOV)
  expect(profileState(complete, null).step).toBe(2)
  expect(profileState(complete, { profile_reviewed_at: '2026-11-20T00:00:00Z', profile_criteria: [] }).step).toBe(3)
  const four = profileState(complete, { profile_reviewed_at: '2026-11-20T00:00:00Z', profile_criteria: ['banque', 'loueur_specialise', 'BNP'] })
  expect([four.step, four.criteria]).toEqual([4, ['Banque', 'Loueur spécialisé']])
  // Publié mais une pièce en vérification : pas encore complet
  const waiting = pieceChecklist(OLD, [...all().slice(1), doc('kbis', 'en_verification')], 'dossier', NOV)
  const w = profileState(waiting, { profile_reviewed_at: '2026-11-20T00:00:00Z', profile_criteria: ['banque'] })
  expect([w.step, w.toDo.length]).toEqual([1, 0])
  const expired = pieceChecklist(OLD, [...all().slice(1), doc('kbis', 'validee', { period_end: '2026-06-01' })], 'dossier', NOV)
  expect(profileState(expired, { profile_reviewed_at: '2026-11-20T00:00:00Z', profile_criteria: ['banque'] }).step).toBe(1)
})

test('activité et critères : champs bornés, effectif entier, types de financeur seulement', () => {
  expect(parseActivity(form({ description: ' Boulangerie ', headcount: '14', main_clients: '', seasonality: 'Décembre' })))
    .toEqual({ description: 'Boulangerie', headcount: 14, main_clients: null, seasonality: 'Décembre' })
  expect(parseActivity(form({ headcount: '' })).headcount).toBeNull()
  expect(() => parseActivity(form({ headcount: '3,5' }))).toThrow(ActivityError)
  expect(parseCriteria(form({ criteria: ['banque', 'banque', 'Grenke', 'loueur_independant'] }))).toEqual(['banque', 'loueur_independant'])
})

test('lecture de Claude : compare le SIREN, garde l’exercice attendu d’une liasse d’une autre année', () => {
  const e = { kind: 'liasse' as const, year: 2024, companyName: 'Atelier', siren: '123 456 789', today: '2026-11-24' }
  const ok = toPieceReading({ detected_kind: 'liasse', siren: '123456789', period_end: '2024-12-31', summary: 'Liasse 2024', issues: [], revenue: 1240000 }, e)
  expect(ok).toEqual({
    check: { kind_ok: true, company_ok: true, period_ok: true, summary: 'Liasse 2024', issues: [], suggested_note: null, revenue: 1240000, net_result: null },
    periodEnd: '2024-12-31',
  })
  const wrong = toPieceReading({ detected_kind: 'liasse', siren: '999999999', period_end: '2023-12-31', summary: 'Liasse 2023', issues: ['Ce fichier ressemble à la liasse 2023. Déposez celle de 2024.'] }, e)
  expect(wrong.check).toMatchObject({ company_ok: false, period_ok: false, suggested_note: 'Ce fichier ressemble à la liasse 2023. Déposez celle de 2024.' })
  expect(wrong.periodEnd).toBeNull()
  const kbis = toPieceReading({ detected_kind: 'kbis', document_date: '2026-11-02', summary: 'Kbis', issues: [] }, { ...e, kind: 'kbis', year: null })
  expect([kbis.periodEnd, kbis.check.company_ok]).toEqual(['2026-11-02', null])
  expect(toPieceReading('n’importe quoi', e).check.issues).toEqual([])
})
