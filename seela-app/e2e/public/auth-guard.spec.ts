import { test, expect } from '@playwright/test'

// Toutes les routes /app et /admin sont protégées : sans session → /auth.
const protectedRoutes = ['/app', '/app/dashboard', '/app/nouveau', '/app/contrats', '/app/offres', '/app/onboarding', '/admin']

for (const path of protectedRoutes) {
  test(`${path} redirige vers /auth sans session`, async ({ page }) => {
    await page.goto(path)
    await expect(page).toHaveURL(/\/auth$/)
  })
}

test('/auth affiche connexion et inscription', async ({ page }) => {
  await page.goto('/auth')
  await expect(page.locator('input[type="email"]')).toBeVisible()
  await expect(page.locator('input[type="password"]').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Créer un compte' })).toBeVisible()
})

test('lien de confirmation expiré ou ouvert ailleurs : retour sur /auth avec un message clair', async ({ page }) => {
  await page.goto('/auth/callback?code=lien-invalide')
  await expect(page).toHaveURL(/\/auth\?error=auth_callback_error$/)
  // (Next ajoute son propre role="alert" pour annoncer les navigations : on vise le message)
  await expect(page.getByRole('alert').filter({ hasText: 'expiré ou a été ouvert dans un autre navigateur' })).toBeVisible()
  await expect(page.locator('input[type="email"]')).toBeVisible()
})

test('inscription : mots de passe différents → erreur', async ({ page }) => {
  await page.goto('/auth')
  await page.getByRole('button', { name: 'Créer un compte' }).click()
  await page.locator('input[type="email"]').fill('e2e@example.com')
  const passwords = page.locator('input[type="password"]')
  await passwords.nth(0).fill('motdepasse-1')
  await passwords.nth(1).fill('motdepasse-2')
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText('Les mots de passe ne correspondent pas.')).toBeVisible()
})

test('mot de passe oublié : lien depuis /auth, email pré-rempli, confirmation sans envoi réel', async ({ page }) => {
  // Aucun email pendant les tests : l'appel à Supabase est simulé
  let recoverCalls = 0
  await page.route('**/auth/v1/recover**', (route) => {
    recoverCalls++
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/auth')
  await page.locator('input[type="email"]').fill('e2e@example.com')
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click()
  await expect(page).toHaveURL(/\/auth\/mot-de-passe-oublie\?email=e2e%40example\.com$/)
  await expect(page.locator('input[type="email"]')).toHaveValue('e2e@example.com')
  await page.getByRole('button', { name: 'Recevoir le lien' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Si un compte existe pour e2e@example.com' })).toBeVisible()
  expect(recoverCalls).toBe(1)
})

test('lien de mot de passe oublié expiré : retour à la demande avec un message clair', async ({ page }) => {
  await page.goto('/auth/callback?code=lien-invalide&next=%2Fauth%2Fnouveau-mot-de-passe')
  await expect(page).toHaveURL(/\/auth\/mot-de-passe-oublie\?error=reset_link_error$/)
  await expect(page.getByRole('alert').filter({ hasText: 'Demandez un nouveau lien' })).toBeVisible()
})

test('nouveau mot de passe sans session : invite à redemander un lien', async ({ page }) => {
  await page.goto('/auth/nouveau-mot-de-passe')
  await expect(page.getByRole('alert').filter({ hasText: 'Ce lien n’est plus valable' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Demander un nouveau lien' })).toHaveAttribute('href', '/auth/mot-de-passe-oublie')
})

test('lien de connexion : email requis, puis envoi simulé et confirmation', async ({ page }) => {
  // Aucun email pendant les tests : l'appel à Supabase est simulé
  const otpBodies: string[] = []
  await page.route('**/auth/v1/otp**', (route) => {
    otpBodies.push(route.request().postData() ?? '')
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/auth')
  const sendLink = page.getByRole('button', { name: 'Recevoir un lien de connexion par email' })
  await sendLink.click()
  await expect(page.getByRole('alert').filter({ hasText: 'Saisissez votre email' })).toBeVisible()
  expect(otpBodies).toHaveLength(0)

  await page.locator('input[type="email"]').fill('e2e@example.com')
  await sendLink.click()
  await expect(page.getByRole('status').filter({ hasText: 'Un lien de connexion a été envoyé à e2e@example.com' })).toBeVisible()
  expect(otpBodies).toHaveLength(1)
  expect(otpBodies[0]).toContain('e2e@example.com')
})

test('Google : départ vers Supabase avec retour sur /auth/callback', async ({ page }) => {
  let authorizeUrl = ''
  await page.route('**/auth/v1/authorize**', (route) => {
    authorizeUrl = route.request().url()
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<p>Google simulé</p>' })
  })
  await page.goto('/auth')
  await page.getByRole('button', { name: 'Continuer avec Google' }).click()
  await expect(page.getByText('Google simulé')).toBeVisible()
  const url = new URL(authorizeUrl)
  expect(url.searchParams.get('provider')).toBe('google')
  expect(url.searchParams.get('redirect_to')).toMatch(/\/auth\/callback\?via=google$/)
})

test('Google annulé : retour sur /auth avec un message clair', async ({ page }) => {
  await page.goto('/auth/callback?via=google&error=access_denied')
  await expect(page).toHaveURL(/\/auth\?error=oauth_error$/)
  await expect(page.getByRole('alert').filter({ hasText: 'Google n’a pas abouti' })).toBeVisible()
})
