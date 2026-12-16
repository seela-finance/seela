import { test, expect } from '@playwright/test'
import { demoRouting } from '../../lib/demo'
import { DEMO_PEOPLE, demoAccounts, type DemoPerson } from '../../lib/demo-accounts'

test('démo : chaque email part vers la boîte démo, le vrai destinataire dans le sujet', () => {
  expect(demoRouting(['a@x.fr', 'b@x.fr'], 'Pièce à contrôler', 'demo@everlease.fr'))
    .toEqual({ to: 'demo@everlease.fr', subject: '[Démo · a@x.fr, b@x.fr] Pièce à contrôler' })
  // Sans boîte démo : aucun destinataire, donc aucun envoi
  expect(demoRouting('client@x.fr', 'Vos offres\r\n', null).to).toBeNull()
})

test('démo : un jeu par personne, sans email ni SIREN partagé, SIREN fictifs en 990', () => {
  const people = Object.keys(DEMO_PEOPLE) as DemoPerson[]
  const all = people.flatMap(p => Object.values(demoAccounts(p)))
  const emails = all.map(a => a.email)
  const sirens = all.flatMap(a => [a.company?.siren, a.prospect?.siren]).filter(Boolean) as string[]
  expect(new Set(emails).size).toBe(emails.length)
  expect(new Set(sirens).size).toBe(sirens.length)
  expect(sirens.every(s => /^990\d{6}$/.test(s))).toBe(true)
  expect(emails.every(e => e.endsWith('@demo.everlease.fr'))).toBe(true)
  // Seul Louis a tous les droits dans l'admin de démo
  expect(people.map(p => demoAccounts(p).admin.adminRole)).toEqual(['admin', 'commercial', 'commercial'])
})
