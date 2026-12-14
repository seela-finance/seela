import { test, expect } from '@playwright/test'

const PATH = '/simulateur-location-financiere'

test.describe('Simulateur de location financière', () => {
  test('affiche le loyer tout de suite et suit le montant et la durée', async ({ page }) => {
    await page.goto(PATH)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simulateur de location financière')
    const monthly = page.getByTestId('sim-monthly')
    // 25 000 € HT sur 48 mois par défaut : 2,63 % → 658 €
    await expect(monthly).toContainText('658')

    await page.getByLabel('Montant de votre devis (€ HT)').fill('40000')
    await page.getByText('36 mois', { exact: false }).first().click()
    await expect(monthly).toContainText('1 328')

    await page.getByLabel('Montant de votre devis (€ HT)').fill('500000')
    await expect(monthly).toHaveCount(0)
    await expect(page.locator('.sim__result')).toContainText('notre équipe étudie votre projet sur mesure')
  })

  test('le comparatif se débloque après le formulaire, qui transmet la simulation', async ({ page }) => {
    let payload: Record<string, unknown> | null = null
    await page.route('**/api/contact-expert', async (route) => {
      payload = route.request().postDataJSON()
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) })
    })
    await page.goto(PATH)

    // Seule la durée choisie (48 mois) est lisible avant le formulaire.
    await expect(page.getByTestId('sim-row-48')).toContainText('658')
    await expect(page.getByTestId('sim-row-36')).toContainText('••••')

    await page.getByRole('link', { name: 'Faire vérifier mon projet' }).click()
    const form = page.locator('#sim-form')
    await form.getByLabel('Entreprise').fill('Boulangerie de test E2E')
    await form.getByLabel('Prénom').fill('Camille')
    await form.getByLabel('Nom', { exact: true }).fill('Test')
    await form.getByLabel('E-mail professionnel').fill('camille@example.test')
    await form.getByLabel('Téléphone').fill('0612345678')
    await form.getByRole('button', { name: 'Débloquer mon comparatif' }).click()

    await expect(form.getByRole('status')).toContainText("Merci, c'est noté.")
    await expect(page.getByTestId('sim-row-36')).toContainText('840')
    await expect(page.getByTestId('sim-row-36')).not.toContainText('••••')
    expect(payload).toMatchObject({ entreprise: 'Boulangerie de test E2E', email: 'camille@example.test' })
    expect(String((payload as unknown as { origine: string }).origine).replace(/\s/g, ' ')).toBe('Simulateur location financière · 25 000 € HT · 48 mois · ≈ 658 € HT/mois')
  })

  test('respecte les règles de vérité et est indexable', async ({ page }) => {
    await page.goto(PATH)
    await expect(page.locator('main')).toContainText("Sous réserve d'acceptation du dossier par le financeur.")
    await expect(page.locator('main')).toContainText('hors assurance et services')
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /simulateur-location-financiere$/)
    const body = await page.locator('main').innerText()
    expect(body).not.toMatch(/grenke|bnp|leasecom|corhofi/i)
  })

  test('les boutons « Estimer mon financement » des pages SEO mènent au simulateur', async ({ page }) => {
    await page.goto('/secteurs/boulangerie-patisserie')
    await expect(page.locator('main').getByRole('link', { name: /Estimer mon financement/ }).first()).toHaveAttribute('href', PATH)
  })
})
