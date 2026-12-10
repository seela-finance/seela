import { test, expect } from '@playwright/test'
import { EMAIL_STATUS_INFO, OwnerChoiceError, parseOwnerChoice } from '../../lib/email-log'

test('responsable du dossier : un membre de l’équipe, ou personne', () => {
  const team = ['a1', 'a2']
  expect(parseOwnerChoice('a2', team)).toBe('a2')
  expect(parseOwnerChoice(' a1 ', team)).toBe('a1')
  expect(parseOwnerChoice('', team)).toBeNull()
  expect(parseOwnerChoice(null, team)).toBeNull()
  expect(() => parseOwnerChoice('intrus', team)).toThrow(OwnerChoiceError)
})

test('chaque statut du journal a un libellé', () => {
  expect(EMAIL_STATUS_INFO.sent.label).toBe('Envoyé')
  expect(EMAIL_STATUS_INFO.failed.label).toBe('Échec')
  expect(EMAIL_STATUS_INFO.redirected.label).toBe('Test')
})
