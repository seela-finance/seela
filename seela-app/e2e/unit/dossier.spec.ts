import { test, expect } from '@playwright/test'
import {
  addBusinessDays, autoSituations, DossierInputError, dossierChecklist, dossierProgress, dossierToDo, initialPieces, nextReminder,
  parseAmount, parseAssistedInput, parseHubspotUrl, reminderDue, situationPieces, type ReminderState, type RequestPiece,
} from '../../lib/dossier'
import { latestByKind, pieceChecklist, type PieceDoc } from '../../lib/pieces'

const DEC = new Date('2026-12-14T10:00:00Z') // lundi
const OLD = { creation_year: 2015 }

const doc = (kind: string, status: string, over: Partial<PieceDoc> = {}): PieceDoc => ({
  id: `${kind}-${status}-${over.request_piece_id ?? ''}-${over.created_at ?? '1'}`, kind, status, path: `companies/c/pieces/${kind}.pdf`, file_name: `${kind}.pdf`,
  review_note: null, created_at: over.created_at ?? '2026-12-01T00:00:00Z', reviewed_at: null, deleted_at: null, ...over,
})
const piece = (id: string, kind: string, over: Partial<RequestPiece> = {}): RequestPiece => ({
  id, kind, label: null, reason: null, source: 'situation', removed_at: null, created_at: `2026-12-14T09:00:0${id.length % 10}Z`, ...over,
})

// ─── Situations ──────────────────────────────────────────────────────────────

test('situations automatiques : plus de 100 000 € HT, société de moins de deux ans', () => {
  expect(autoSituations({ amount: 68_000, creationYear: 2015 }, DEC)).toEqual([])
  expect(autoSituations({ amount: 100_000, creationYear: 2015 }, DEC)).toEqual([])
  expect(autoSituations({ amount: 140_000, creationYear: 2015 }, DEC)).toEqual(['gros_montant'])
  expect(autoSituations({ amount: 40_000, creationYear: 2026 }, DEC)).toEqual(['jeune'])
  expect(autoSituations({ amount: null, creationYear: null }, DEC)).toEqual([])
})

test('pièces des situations, sans doublon (facture d’origine commune au lease-back et à l’occasion)', () => {
  expect(situationPieces(['lease_back', 'occasion']).map(p => p.kind)).toEqual(['facture_origine', 'inscriptions', 'photos'])
  expect(situationPieces(['caution', 'gros_montant']).map(p => p.kind)).toEqual(['situation', 'plan_financement', 'caution_identite', 'caution_comptes'])
})

test('pièces initiales : le devis, puis les situations, puis les ajouts de l’équipe (sans doublon sauf « autre »)', () => {
  const out = initialPieces({
    situations: ['occasion'],
    extras: [
      { kind: 'kbis', label: null, reason: 'Le financeur le demande.' },
      { kind: 'facture_origine', label: null, reason: null },
      { kind: 'autre', label: 'Bail commercial', reason: null },
    ],
  })
  expect(out.map(p => [p.kind, p.source, p.label])).toEqual([
    ['devis', 'situation', null], ['facture_origine', 'situation', null], ['kbis', 'equipe', null], ['autre', 'equipe', 'Bail commercial'],
  ])
})

// ─── Pièces du dossier ───────────────────────────────────────────────────────

test('liste du dossier : la liasse du profil, puis les pièces demandées ; le bonus exclut ce qui est déjà demandé', () => {
  const pieces = [piece('p1', 'devis'), piece('p22', 'situation', { source: 'equipe', reason: 'Pour ce montant.' }), piece('p333', 'autre', { label: 'Bail commercial' })]
  const list = dossierChecklist(OLD, [], pieces, DEC)
  expect(list.required.map(r => [r.key, r.label, r.status])).toEqual([
    ['liasse-2025', 'Dernière liasse fiscale 2025', 'a_deposer'],
    ['rp-p1', 'Devis du matériel', 'a_deposer'],
    ['situation', 'Situation comptable de l’année en cours', 'a_deposer'],
    ['rp-p333', 'Bail commercial', 'a_deposer'],
  ].map(([k, , s]) => [k, list.required.find(r => r.key === k)!.label, s]))
  expect(list.required.find(r => r.key === 'situation')!.why).toBe('Pour ce montant.')
  expect(list.required.find(r => r.key === 'situation')!.requestPieceId).toBe('p22')
  expect(list.bonus.map(r => r.key)).toEqual(['releves', 'liasse-2024'])
})

test('une pièce du dossier ne se rattache qu’à son document ; une pièce retirée ne compte plus', () => {
  const pieces = [piece('p1', 'devis'), piece('p22', 'facture_origine', { removed_at: '2026-12-14T11:00:00Z' })]
  const docs = [
    doc('liasse', 'validee', { period_end: '2025-12-31' }),
    doc('devis', 'validee', { request_piece_id: 'p1' }),
    // Devis d'un autre dossier de la même société : ignoré
    doc('devis', 'en_verification', { request_piece_id: 'autre', created_at: '2026-12-10T00:00:00Z' }),
  ]
  const list = dossierChecklist(OLD, docs, pieces, DEC)
  expect(list.required.map(r => [r.key, r.status])).toEqual([['liasse-2025', 'validee'], ['rp-p1', 'validee']])
  expect(dossierProgress(list)).toEqual({ done: 2, total: 2, complete: true })
  expect(dossierToDo(list)).toEqual([])
})

test('progression : un refus revient dans « à faire », une pièce en vérification attend l’équipe', () => {
  const pieces = [piece('p1', 'devis'), piece('p22', 'photos')]
  const docs = [
    doc('liasse', 'en_verification', { period_end: '2025-12-31' }),
    doc('devis', 'refusee', { request_piece_id: 'p1' }),
  ]
  const list = dossierChecklist(OLD, docs, pieces, DEC)
  expect(dossierProgress(list)).toEqual({ done: 0, total: 3, complete: false })
  expect(dossierToDo(list).map(r => r.key)).toEqual(['rp-p1', 'rp-p22'])
})

test('les documents d’un dossier ne remplissent pas le profil de la société', () => {
  const docs = [doc('situation', 'validee', { request_piece_id: 'p9' })]
  expect(latestByKind(docs).get('situation')).toBeUndefined()
  // La liste du profil ignore aussi les pièces propres à un dossier (devis, photos…)
  expect(pieceChecklist(OLD, [doc('devis', 'validee', { request_piece_id: 'p1' })], 'dossier', DEC).some(r => r.kind === 'devis')).toBe(false)
})

// ─── Relances ────────────────────────────────────────────────────────────────

test('jours ouvrés : du lundi au vendredi', () => {
  expect(addBusinessDays(new Date('2026-12-14T15:00:00Z'), 2).toISOString().slice(0, 10)).toBe('2026-12-16') // lundi → mercredi
  expect(addBusinessDays(new Date('2026-12-17T15:00:00Z'), 2).toISOString().slice(0, 10)).toBe('2026-12-21') // jeudi → lundi
  expect(addBusinessDays(new Date('2026-12-19T10:00:00Z'), 5).toISOString().slice(0, 10)).toBe('2026-12-25') // samedi → vendredi
})

const base: ReminderState = {
  status: 'draft', invitedAt: '2026-12-14T15:00:00Z', lastClientActivityAt: null, reminderCount: 0, pausedAt: null, completedAt: null, toDo: 2,
}

test('relance 1 à J+2 ouvrés à 9 h, relance 2 à J+5 ouvrés, deux au plus', () => {
  expect(nextReminder(base)).toEqual({ n: 1, dueAt: new Date('2026-12-16T08:00:00Z') })
  expect(nextReminder({ ...base, reminderCount: 1 })).toEqual({ n: 2, dueAt: new Date('2026-12-21T08:00:00Z') })
  expect(nextReminder({ ...base, reminderCount: 2 })).toBeNull()
  expect(reminderDue(base, new Date('2026-12-16T07:59:00Z'))).toBeNull()
  expect(reminderDue(base, new Date('2026-12-16T08:00:00Z'))).toBe(1)
})

test('chaque action du client repousse la relance suivante', () => {
  expect(nextReminder({ ...base, lastClientActivityAt: '2026-12-16T07:00:00Z' })).toEqual({ n: 1, dueAt: new Date('2026-12-18T08:00:00Z') })
  // Une activité antérieure à l'invitation ne compte pas
  expect(nextReminder({ ...base, lastClientActivityAt: '2026-12-01T07:00:00Z' })?.dueAt).toEqual(new Date('2026-12-16T08:00:00Z'))
})

test('aucune relance : sans invitation, en pause, dossier complet ou transmis, rien à déposer', () => {
  expect(nextReminder({ ...base, invitedAt: null })).toBeNull()
  expect(nextReminder({ ...base, pausedAt: '2026-12-15T10:00:00Z' })).toBeNull()
  expect(nextReminder({ ...base, completedAt: '2026-12-15T10:00:00Z' })).toBeNull()
  expect(nextReminder({ ...base, status: 'submitted' })).toBeNull()
  expect(nextReminder({ ...base, toDo: 0 })).toBeNull()
})

// ─── Formulaire « Nouveau dossier » ──────────────────────────────────────────

const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x)
  return f
}
const VALID = { siren: '123 456 789', email: ' Marie@Boulangerie.fr ', assetLabel: 'Four mixte', amount: '68 000', durationMonths: '60' }

test('lecture du formulaire : champs nettoyés, situations et pièces en plus', () => {
  const input = parseAssistedInput(form({
    ...VALID, situations: ['occasion', 'inconnue'], extras: ['kbis', 'pas_une_piece', 'autre'], otherLabel: 'Bail commercial',
    extraReason: 'Le financeur le demande.', ownerId: 'u1', hubspotDealUrl: 'https://app-eu1.hubspot.com/contacts/1/record/0-3/2',
  }), ['u1'])
  expect(input).toMatchObject({
    siren: '123456789', email: 'marie@boulangerie.fr', amount: 68000, durationMonths: 60, situations: ['occasion'], ownerId: 'u1', leaseBack: false,
    extras: [{ kind: 'kbis', label: null, reason: 'Le financeur le demande.' }, { kind: 'autre', label: 'Bail commercial', reason: 'Le financeur le demande.' }],
  })
})

test('lecture du formulaire : erreurs explicites', () => {
  expect(() => parseAssistedInput(form({ ...VALID, siren: '1234' }), [])).toThrow(DossierInputError)
  expect(() => parseAssistedInput(form({ ...VALID, email: 'pas-un-email' }), [])).toThrow('Email du contact invalide.')
  expect(() => parseAssistedInput(form({ ...VALID, amount: '0' }), [])).toThrow('Montant HT invalide.')
  expect(() => parseAssistedInput(form({ ...VALID, durationMonths: '120' }), [])).toThrow('Durée entre 12 et 84 mois.')
  expect(() => parseAssistedInput(form({ ...VALID, ownerId: 'intrus' }), ['u1'])).toThrow('Responsable inconnu.')
  expect(() => parseAssistedInput(form({ ...VALID, hubspotDealUrl: 'https://evil.example.com/hubspot.com' }), [])).toThrow(DossierInputError)
})

test('montant à la française et lien HubSpot', () => {
  expect(parseAmount('68 000,50 €')).toBe(68000.5)
  expect(parseAmount('-5')).toBeNull()
  expect(parseAmount('20 000 000')).toBeNull()
  expect(parseHubspotUrl('')).toBeNull()
  expect(parseHubspotUrl('https://app.hubspot.com/contacts/1/deal/2')).toBe('https://app.hubspot.com/contacts/1/deal/2')
  expect(() => parseHubspotUrl('http://app.hubspot.com/x')).toThrow(DossierInputError)
  expect(() => parseHubspotUrl('https://hubspot.com.evil.fr/x')).toThrow(DossierInputError)
})

test('liste du dossier : une pièce du profil déposée hors liste (Kbis reçu par email) apparaît en plus', () => {
  const list = dossierChecklist(OLD, [doc('kbis', 'validee', { period_end: '2026-12-10' })], [piece('p1', 'devis')], DEC)
  expect(list.bonus.map(r => [r.key, r.tier, r.status])).toEqual([
    ['situation', 'bonus', 'a_deposer'], ['releves', 'bonus', 'a_deposer'], ['liasse-2024', 'bonus', 'a_deposer'], ['kbis', 'autre', 'validee'],
  ])
  // Demandé par l'équipe, le Kbis n'apparaît qu'une fois, dans les pièces demandées
  const asked = dossierChecklist(OLD, [doc('kbis', 'validee', { period_end: '2026-12-10' })], [piece('p1', 'devis'), piece('p22', 'kbis', { source: 'equipe' })], DEC)
  expect(asked.required.filter(r => r.kind === 'kbis').map(r => r.status)).toEqual(['validee'])
  expect(asked.bonus.some(r => r.kind === 'kbis')).toBe(false)
})
