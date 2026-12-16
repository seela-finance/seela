import { test, expect } from '@playwright/test'
import {
  leaserSafeReading,
  leaserMessage, leaserSubject, linkActive, readShareToken, shareToken, sharedDocs, sinceLabel, submissionFollowUp, submissionView,
  type ShareEvent, type ShareLinkRow, type SubmissionRow,
} from '../../lib/transmission'
import type { PieceDoc } from '../../lib/pieces'

const LINK_ID = '3f1c2b9a-4d5e-4f60-8a7b-1c2d3e4f5a6b'
const SECRET = 'secret-de-test'

test('jeton du lien : authentique, falsifié, autre clé, format', () => {
  const token = shareToken(LINK_ID, SECRET)
  expect(token.startsWith(`${LINK_ID}.`)).toBe(true)
  expect(readShareToken(token, SECRET)).toBe(LINK_ID)
  expect(readShareToken(token, 'autre-secret')).toBeNull()
  expect(readShareToken(`${LINK_ID}.${'A'.repeat(32)}`, SECRET)).toBeNull()
  const other = '3f1c2b9a-4d5e-4f60-8a7b-1c2d3e4f5a6c'
  expect(readShareToken(`${other}.${token.split('.')[1]}`, SECRET)).toBeNull()
  expect(readShareToken('pas-un-jeton', SECRET)).toBeNull()
  expect(readShareToken(`${token}.x`, SECRET)).toBeNull()
  expect(readShareToken(token, '')).toBeNull()
  expect(() => shareToken(LINK_ID, '')).toThrow()
})

const sub = (over: Partial<SubmissionRow> = {}): SubmissionRow & { leaser_name: string } => ({
  id: 's1', request_id: 'r1', leaser_id: 'l1', channel: 'link', status: 'pending', sent_at: null, responded_at: null, response_note: null,
  external_ref: null, credit_note_path: null, credit_note_name: null, created_at: '2026-12-14T09:00:00Z', leaser_name: 'Grenke', ...over,
})
const link = (over: Partial<ShareLinkRow> = {}): ShareLinkRow => ({ id: 'k1', expires_at: '2027-01-14T09:00:00Z', revoked_at: null, created_at: '2026-12-15T09:00:00Z', ...over })
const open = (at: string): ShareEvent => ({ link_id: 'k1', kind: 'open', created_at: at })

test('état d’un envoi : prêt, lien créé, envoyé, ouvert, expiré, réponses', () => {
  const now = new Date('2026-12-16T10:00:00Z')
  expect(submissionView(sub(), null, [], now)).toMatchObject({ label: 'Prêt' })
  expect(submissionView(sub(), link(), [], now)).toMatchObject({ label: 'Lien créé' })
  expect(submissionView(sub({ status: 'sent', sent_at: '2026-12-15T17:00:00Z' }), link(), [], now)).toMatchObject({ label: 'Envoyé', tone: 'neutral' })
  const opened = submissionView(sub({ status: 'sent', sent_at: '2026-12-15T17:00:00Z' }), link(), [open('2026-12-16T09:42:00Z'), open('2026-12-16T09:50:00Z'), { link_id: 'k1', kind: 'download', created_at: '2026-12-16T09:51:00Z' }], now)
  expect(opened).toMatchObject({ label: 'Ouvert · 2 fois', tone: 'accent' })
  expect(opened.detail).toContain('1 téléchargement')
  expect(submissionView(sub({ status: 'sent', sent_at: '2026-12-01T17:00:00Z' }), link({ expires_at: '2026-12-10T00:00:00Z' }), [], now)).toMatchObject({ label: 'Lien expiré', tone: 'warning' })
  expect(submissionView(sub({ status: 'refused', responded_at: '2026-12-13T10:00:00Z', response_note: 'hors cible' }), null, [], now).detail).toContain('hors cible')
  expect(submissionView(sub({ status: 'accepted' }), null, [], now)).toMatchObject({ label: 'Accord', tone: 'ok' })
  expect(submissionView(sub({ channel: 'portal' }), null, [], now)).toMatchObject({ label: 'À saisir dans le portail' })
  // Les événements d'un ancien lien ne comptent pas
  expect(submissionView(sub({ status: 'sent', sent_at: '2026-12-15T17:00:00Z' }), link({ id: 'k2' }), [open('2026-12-16T09:42:00Z')], now)).toMatchObject({ label: 'Envoyé' })
})

test('lien actif : ni révoqué, ni expiré', () => {
  const now = new Date('2026-12-16T10:00:00Z')
  expect(linkActive(link(), now)).toBe(true)
  expect(linkActive(link({ revoked_at: '2026-12-15T10:00:00Z' }), now)).toBe(false)
  expect(linkActive(link({ expires_at: '2026-12-16T09:00:00Z' }), now)).toBe(false)
  expect(linkActive(null, now)).toBe(false)
})

test('rappels : comptés en jours ouvrés depuis l’envoi noté', () => {
  // Envoyé un vendredi : non ouvert le mardi suivant (2 jours ouvrés), sans réponse le vendredi d'après (5)
  const sent = sub({ status: 'sent', sent_at: '2026-12-11T17:00:00Z' })
  expect(submissionFollowUp(sent, link(), [], new Date('2026-12-14T10:00:00Z'))).toBeNull()
  expect(submissionFollowUp(sent, link(), [], new Date('2026-12-15T10:00:00Z'))).toMatchObject({ kind: 'not_opened' })
  expect(submissionFollowUp(sent, link(), [open('2026-12-12T08:00:00Z')], new Date('2026-12-15T10:00:00Z'))).toBeNull()
  expect(submissionFollowUp(sent, link(), [open('2026-12-12T08:00:00Z')], new Date('2026-12-18T10:00:00Z'))).toMatchObject({ kind: 'no_answer' })
  expect(submissionFollowUp(sent, link({ expires_at: '2026-12-17T00:00:00Z' }), [], new Date('2026-12-18T10:00:00Z'))).toMatchObject({ kind: 'link_expired' })
  // Pas encore envoyé : à faire tout de suite
  expect(submissionFollowUp(sub(), null, [], new Date('2026-12-14T10:00:00Z'))).toMatchObject({ kind: 'link_missing' })
  expect(submissionFollowUp(sub(), link(), [], new Date('2026-12-15T10:00:00Z'))).toMatchObject({ kind: 'link_unsent' })
  expect(submissionFollowUp(sub({ status: 'more_info', response_note: 'relevés' }), link(), [], new Date('2026-12-15T10:00:00Z'))).toMatchObject({ kind: 'more_info' })
  expect(submissionFollowUp(sub({ status: 'accepted' }), link(), [], new Date('2026-12-30T10:00:00Z'))).toBeNull()
  expect(submissionFollowUp(sub({ status: 'refused' }), link(), [], new Date('2026-12-30T10:00:00Z'))).toBeNull()
  expect(sinceLabel('2026-12-11T17:00:00Z', new Date('2026-12-15T10:00:00Z'))).toBe('2 j ouvrés')
  expect(sinceLabel('2026-12-15T08:00:00Z', new Date('2026-12-15T10:00:00Z'))).toBe('aujourd’hui')
})

const doc = (over: Partial<PieceDoc>): PieceDoc => ({
  id: over.id ?? 'd', kind: 'kbis', status: 'validee', path: `companies/c1/pieces/${over.id ?? 'd'}.pdf`, file_name: 'f.pdf', review_note: null,
  created_at: '2026-12-01T10:00:00Z', reviewed_at: '2026-12-02T10:00:00Z', ...over,
})

test('pièces montrées au financeur : validées, la dernière de chaque nature, jamais le RIB ni un autre dossier', () => {
  const docs = [
    doc({ id: 'kbis-old', kind: 'kbis', created_at: '2026-10-01T10:00:00Z' }),
    doc({ id: 'kbis', kind: 'kbis', created_at: '2026-12-01T10:00:00Z' }),
    doc({ id: 'l25', kind: 'liasse', period_end: '2025-12-31' }),
    doc({ id: 'l24', kind: 'liasse', period_end: '2024-12-31' }),
    doc({ id: 'rel', kind: 'releves', status: 'en_verification' }),
    doc({ id: 'rib', kind: 'rib' }),
    doc({ id: 'gone', kind: 'statuts', deleted_at: '2026-12-03T10:00:00Z' }),
    doc({ id: 'devis', kind: 'devis', request_piece_id: 'rp-1' }),
    doc({ id: 'other', kind: 'devis', request_piece_id: 'rp-autre-dossier' }),
    doc({ id: 'cv', kind: 'autre', request_piece_id: 'rp-2' }),
  ]
  const out = sharedDocs(docs, new Set(['rp-1', 'rp-2']), new Map([['rp-2', 'Plan de trésorerie']]))
  expect(out.materiel.map(d => d.id)).toEqual(['devis'])
  expect(out.societe.map(d => d.id)).toEqual(['kbis', 'l25', 'l24', 'cv'])
  expect(out.societe.find(d => d.id === 'l24')?.label).toBe('Liasse fiscale 2024')
  expect(out.societe.find(d => d.id === 'cv')?.label).toBe('Plan de trésorerie')
})

test('message proposé : vouvoiement, prénom du contact, chiffres, lien et date de fin', () => {
  const input = {
    contactName: 'Florent Martin', companyName: 'Fournil des Halles', city: 'Marseille', legalForm: 'SAS',
    assetLabel: 'Four à sole', supplierName: 'Bongard', amount: 84000, durationMonths: 60,
    pieces: ['Devis', 'Extrait Kbis'], link: 'https://www.everlease.fr/f/abc', expiresAt: '2027-01-14T09:00:00Z', senderName: 'Louis',
  }
  const msg = leaserMessage(input)
  expect(msg.startsWith('Bonjour Florent,')).toBe(true)
  expect(msg).toContain('Fournil des Halles (SAS, Marseille) : Four à sole (Bongard), 84 000 € HT, sur 60 mois.')
  expect(msg).toContain('https://www.everlease.fr/f/abc')
  expect(msg).toContain('14 janvier')
  expect(msg).toContain('Tout est sur ce lien : les pièces (Devis, Extrait Kbis).')
  expect(leaserMessage({ ...input, withNote: true, withAnalysis: true })).toContain('Tout est sur ce lien : notre note de crédit, notre lecture du dossier et les pièces (Devis, Extrait Kbis).')
  expect(msg.trim().endsWith('Louis')).toBe(true)
  expect(leaserMessage({ ...input, contactName: null }).startsWith('Bonjour,')).toBe(true)
  expect(leaserSubject(input)).toBe('Dossier Fournil des Halles : 84 000 € HT sur 60 mois')
})

test('lecture montrée au financeur : ni nom de financeur, ni offre, ni taux', () => {
  const r = leaserSafeReading({
    synthese: 'SARL de 7 ans dans le commerce alimentaire. Le loyer de l’offre Grenke représente 3 % du CA. Matériel cohérent avec l’activité.',
    points_forts: ['Fournisseur établi', 'Offre indicative Grenke déjà obtenue (657,80 €/mois, 10,68 %)', 'Ancienneté de 7 ans'],
    points_vigilance: ['Actif peu récupérable', 'Taux élevé chez GREENLEAZE'],
  }, ['Grenke', 'GreenLeaze'])
  expect(r.synthese).toBe('SARL de 7 ans dans le commerce alimentaire. Matériel cohérent avec l’activité.')
  expect(r.points_forts).toEqual(['Fournisseur établi', 'Ancienneté de 7 ans'])
  expect(r.points_vigilance).toEqual(['Actif peu récupérable'])
})
