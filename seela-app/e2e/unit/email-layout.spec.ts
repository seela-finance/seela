import { test, expect } from '@playwright/test'
import { DEFAULT_SIGNATURE, EMAIL_DISCLAIMER, renderEmail, withSignature } from '../../lib/email-layout'
import {
  emailClientContractPieces, emailClientCounterOffer, emailClientEverleaseValidated, emailClientLeaserConfirmed,
  emailClientLeaserRefused, emailClientNewOffer, emailClientPartnerInvitation, emailClientPieceRefused, emailClientPieceRequested, emailClientRequestRefused,
} from '../../lib/email'

const base = { title: 'Titre', text: 'Texte principal' }

test.describe('Gabarit des emails', () => {
  test('le texte libre ne peut pas injecter de HTML', () => {
    const html = renderEmail({ ...base, quote: { text: '<a href="https://piege.example">clic</a>' }, text: 'Ligne 1\nLigne 2' })
    expect(html).not.toContain('<a href="https://piege.example"')
    expect(html).toContain('&lt;a href=&quot;https://piege.example&quot;&gt;')
    expect(html).toContain('Ligne 1<br>Ligne 2')
  })

  test('un seul bouton, la mention indicative si demandée, lisible en sombre, sans SVG', () => {
    const html = renderEmail({ ...base, cta: { label: 'Voir mes offres', href: 'https://www.everlease.fr/app/offres' }, disclaimer: true })
    expect(html.match(/<a href=/g)).toHaveLength(1)
    expect(html).toContain(EMAIL_DISCLAIMER)
    expect(html).toContain('name="color-scheme" content="light dark"')
    expect(html).toContain('prefers-color-scheme: dark')
    expect(html).not.toContain('<svg')
    expect(renderEmail(base)).not.toContain(EMAIL_DISCLAIMER)
  })

  test('la signature devient celle du responsable du dossier, prénom seul', () => {
    const html = renderEmail(base)
    expect(html).toContain(DEFAULT_SIGNATURE)
    const signed = withSignature(html, 'Louis Broutin')
    expect(signed).toContain("Louis, pour l'équipe everlease · répondez à cet email pour lui écrire.")
    expect(signed).not.toContain(DEFAULT_SIGNATURE)
    expect(withSignature(html, null)).toBe(html)
    expect(withSignature(html, '  ')).toBe(html)
    expect(withSignature(html, '<b>X</b>')).not.toContain('<b>')
  })
})

test.describe('Emails de la plateforme au client', () => {
  const ref = 'C-1234-ABCD'
  const all = [
    emailClientEverleaseValidated({ userEmail: 'c@x.fr', leaserName: 'Financeur A · Banque', monthlyPayment: 410, durationMonths: 48, requestRef: ref, requestId: 'r1' }),
    emailClientLeaserConfirmed({ userEmail: 'c@x.fr', monthlyPayment: 410, durationMonths: 48, requestRef: ref, requestId: 'r1' }),
    emailClientLeaserRefused({ userEmail: 'c@x.fr', requestRef: ref, requestId: 'r1' }),
    emailClientRequestRefused({ userEmail: 'c@x.fr', message: 'Activité hors périmètre.', requestRef: ref }),
    emailClientNewOffer({ userEmail: 'c@x.fr', monthlyPayment: 410, durationMonths: 48, requestRef: ref, requestId: 'r1' }),
    emailClientCounterOffer({ userEmail: 'c@x.fr', previousMonthly: 410, monthlyPayment: 380, durationMonths: 60, message: null, requestRef: ref, requestId: 'r1' }),
    emailClientPartnerInvitation({ clientEmail: 'c@x.fr', partnerName: 'Distrib', clientCompanyName: 'Boulangerie', totalAmount: 15000, monthlyFrom: 380, durationMonths: 48, link: 'https://www.everlease.fr/invitation/t', requestRef: ref }),
    emailClientPieceRefused({ userEmail: 'c@x.fr', pieceLabel: 'Liasse fiscale', note: 'Annexes manquantes' }),
    emailClientContractPieces({ userEmail: 'c@x.fr', requestRef: ref }),
    emailClientPieceRequested({ to: 'c@x.fr', pieceLabel: 'Liasse fiscale 2025', hint: 'Exercice 2025', reason: 'Le financeur veut vos derniers comptes.', assetLabel: 'un four', link: 'https://www.everlease.fr/invitation/t' }),
  ]

  test('objet sans préfixe, un modèle nommé pour le journal, un seul bouton', () => {
    for (const email of all) {
      expect(email.subject, email.template).not.toContain('[everlease]')
      expect(email.template, email.subject).toMatch(/^[a-z_]+$/)
      expect(email.html.match(/<a href=/g), email.template).toHaveLength(1)
    }
  })

  test('jamais de taux ni de nom de financeur ; la mention dès qu’un loyer est affiché', () => {
    for (const email of all) {
      expect(email.html, email.template).not.toMatch(/taux/i)
      expect(email.html, email.template).not.toMatch(/Financeur [A-Z] ·/)
      if (/HT \/ mois/.test(email.html)) expect(email.html, email.template).toContain(EMAIL_DISCLAIMER)
    }
  })

  test('les boutons ouvrent la bonne page du dossier', () => {
    expect(all[0].html).toContain('/app/offres/r1')
    expect(all[1].html).toContain('/app/contrats/r1')
    expect(all[7].html).toContain('/app/compte')
  })
})
