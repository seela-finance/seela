import { test, expect } from '@playwright/test'
import { afterConfirmPath, authCallbackUrl, authCallbackUrlWithNext, authErrorMessage, authErrorText, callbackErrorPath, emailLinkType, NEW_PASSWORD_PATH, passwordResetRedirectUrl, safeNext } from '../../lib/auth-redirect'

test('le lien de confirmation revient sur le site d’inscription', () => {
  expect(authCallbackUrl('https://www.everlease.fr')).toBe('https://www.everlease.fr/auth/callback')
  expect(authCallbackUrl('https://seela-git-develop-everlease.vercel.app/')).toBe('https://seela-git-develop-everlease.vercel.app/auth/callback')
  expect(authCallbackUrl('http://localhost:3000')).toBe('http://localhost:3000/auth/callback')
})

test('après confirmation : onboarding tant qu’il n’est pas terminé', () => {
  expect(afterConfirmPath(false)).toBe('/app/onboarding')
  expect(afterConfirmPath(null)).toBe('/app/onboarding')
  expect(afterConfirmPath(true)).toBe('/app/dashboard')
})

test('message du lien expiré ; code inconnu ignoré', () => {
  expect(authErrorMessage('auth_callback_error')).toMatch(/expiré ou a été ouvert dans un autre navigateur/)
  expect(authErrorMessage('autre')).toBeNull()
  expect(authErrorMessage(null)).toBeNull()
})

test('mot de passe oublié : le lien revient sur le site, puis la page de nouveau mot de passe', () => {
  expect(passwordResetRedirectUrl('https://www.everlease.fr/')).toBe('https://www.everlease.fr/auth/callback?next=%2Fauth%2Fnouveau-mot-de-passe')
  expect(safeNext(NEW_PASSWORD_PATH)).toBe('/auth/nouveau-mot-de-passe')
  expect(safeNext('/auth/autre')).toBeNull()
})

test('lien échoué : mot de passe oublié → nouvelle demande ; sinon message sur /auth', () => {
  expect(callbackErrorPath(NEW_PASSWORD_PATH)).toBe('/auth/mot-de-passe-oublie?error=reset_link_error')
  expect(callbackErrorPath(null)).toBe('/auth?error=auth_callback_error')
  expect(callbackErrorPath('/app/dashboard')).toBe('/auth?error=auth_callback_error')
})

test('lien de connexion et Google : retour sur /auth/callback avec la source, puis le lien d’invitation', () => {
  expect(authCallbackUrlWithNext('https://www.everlease.fr', null)).toBe('https://www.everlease.fr/auth/callback')
  expect(authCallbackUrlWithNext('https://www.everlease.fr', null, 'lien')).toBe('https://www.everlease.fr/auth/callback?via=lien')
  expect(authCallbackUrlWithNext('https://www.everlease.fr', '/invitation/abc', 'google')).toBe('https://www.everlease.fr/auth/callback?via=google&next=%2Finvitation%2Fabc')
  expect(authCallbackUrlWithNext('https://www.everlease.fr', 'https://pirate.example', 'lien')).toBe('https://www.everlease.fr/auth/callback?via=lien')
})

test('Google annulé : message dédié ; lien par email expiré : message habituel', () => {
  expect(callbackErrorPath(null, 'google')).toBe('/auth?error=oauth_error')
  expect(callbackErrorPath(null, 'lien')).toBe('/auth?error=auth_callback_error')
  expect(callbackErrorPath(NEW_PASSWORD_PATH, 'google')).toBe('/auth/mot-de-passe-oublie?error=reset_link_error')
  expect(authErrorMessage('oauth_error')).toMatch(/Google n’a pas abouti/)
})

test('type de lien token_hash : seulement les types connus', () => {
  expect(emailLinkType('magiclink')).toBe('magiclink')
  expect(emailLinkType('email')).toBe('email')
  expect(emailLinkType('autre')).toBeNull()
  expect(emailLinkType(null)).toBeNull()
})

test('erreurs Supabase traduites', () => {
  expect(authErrorText('Unsupported provider: provider is not enabled')).toMatch(/Google n’est pas encore disponible/)
  expect(authErrorText('email rate limit exceeded')).toMatch(/Patientez une minute/)
  expect(authErrorText('For security purposes, you can only request this after 42 seconds.')).toMatch(/Patientez une minute/)
  expect(authErrorText('Invalid login credentials')).toMatch(/Email ou mot de passe incorrect/)
  expect(authErrorText('Autre chose')).toBe('Autre chose')
})
