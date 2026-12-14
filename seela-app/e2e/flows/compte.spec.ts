import { mkdirSync } from 'node:fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { readContext, stagingAdmin, stateFile, type Role } from '../support/staging'

// « Mon profil » et les pièces du profil (docs/pieces-et-compte.md, lot 3) : le client dépose, l'équipe refuse puis valide,
// le client voit l'état et le motif. Le compte « intruder » n'a aucune pièce au départ.

const SCREENS = 'test-results/screens'
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')

async function pageAs(browser: Browser, role: Role) {
  const context = await browser.newContext({ storageState: stateFile(role), locale: 'fr-FR' })
  return context.newPage()
}

async function shot(page: Page, name: string) {
  mkdirSync(SCREENS, { recursive: true })
  await page.screenshot({ path: `${SCREENS}/${name}-desktop.png`, fullPage: true })
  const size = page.viewportSize()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.screenshot({ path: `${SCREENS}/${name}-mobile.png`, fullPage: true })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(overflow, `Débordement à 375 px sur ${name}`).toBe(false)
  if (size) await page.setViewportSize(size)
}

test('mon profil : le client dépose une pièce, l’équipe la refuse puis la valide, le tableau de bord suit', async ({ browser }) => {
  test.setTimeout(240_000)
  const run = readContext()
  const db = stagingAdmin()
  const client = await pageAs(browser, 'intruder')
  const { data: contact } = await db.from('contacts').select('company_id').eq('user_id', run.users.intruder.id).single()
  const companyId = contact!.company_id as string

  await test.step('tableau de bord : la bannière compte la pièce nécessaire', async () => {
    await client.goto('/app/dashboard')
    await expect(client.getByText(/Pièces du dossier : 0\/1/)).toBeVisible()
    await client.getByRole('link', { name: 'Déposer mes pièces' }).click()
    await expect(client).toHaveURL(/\/app\/compte$/)
  })

  const toDo = client.locator('section').filter({ has: client.getByRole('heading', { name: 'À faire' }) })
  const bonus = client.locator('section').filter({ has: client.getByRole('heading', { name: 'Pour renforcer votre dossier' }) })
  const comptes = client.locator('section').filter({ has: client.getByRole('heading', { name: 'Comptes', exact: true }) })
  const banque = client.locator('section').filter({ has: client.getByRole('heading', { name: 'Banque', exact: true }) })
  const liasseLabel = /^Déposer : Liasse fiscale \d{4}$/

  await test.step('mon profil : une seule pièce nécessaire, les autres en plus ; dépôt de la liasse lu par Claude', async () => {
    await expect(client.getByRole('heading', { name: 'Mon profil', level: 1 })).toBeVisible()
    await expect(client.getByText('Il reste 1 élément à fournir, environ 2 minutes.')).toBeVisible()
    await expect(client.getByRole('region', { name: 'Progression du profil' }).getByText('0 / 1')).toBeVisible()
    await expect(client.locator('[aria-current="step"]')).toHaveText('Profil à compléter')
    await expect(bonus.getByText('Relevés des 3 derniers mois')).toBeVisible()
    await expect(bonus.getByText('Situation comptable intermédiaire')).toBeVisible()
    await expect(client.getByText('Extrait Kbis')).toHaveCount(0)
    await shot(client, '40-mon-profil')
    await toDo.getByLabel(liasseLabel).setInputFiles({ name: 'liasse.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(comptes.getByText('En vérification')).toBeVisible({ timeout: 45_000 })
    await expect(comptes.getByText(/liasse\.pdf · lue : Lecture E2E/)).toBeVisible()
    const { data: docs } = await db.from('company_documents').select('kind, status, path, period_end, ai_check').eq('company_id', companyId)
    expect(docs).toEqual([expect.objectContaining({ kind: 'liasse', status: 'en_verification', path: expect.stringMatching(new RegExp(`^companies/${companyId}/pieces/liasse-`)) })])
    expect(docs![0].period_end).toMatch(/^\d{4}-12-31$/)
    expect((docs![0].ai_check as { summary?: string } | null)?.summary).toBe('Lecture E2E : pièce lisible')
  })

  const admin = await pageAs(browser, 'admin')
  await test.step('l’équipe voit la lecture de Claude, refuse avec un motif ; le client le voit', async () => {
    await admin.goto(`/admin/crm/societes/${companyId}`)
    const liasse = admin.getByRole('listitem').filter({ hasText: 'liasse.pdf' })
    await expect(liasse.getByText('En vérification')).toBeVisible()
    await expect(liasse.getByText(/Lecture Claude/)).toBeVisible()
    await liasse.getByRole('button', { name: 'Refuser' }).click()
    await liasse.getByPlaceholder(/Motif pour le client/).fill('Document illisible, merci de scanner en PDF.')
    await liasse.getByRole('button', { name: 'Confirmer le refus' }).click()
    await expect(admin.getByText(/Liasse fiscale \d{4} refusée, le client est prévenu\./)).toBeVisible()
    await shot(admin, '41-admin-pieces')

    await client.reload()
    await expect(toDo.getByText(/Liasse fiscale \d{4} : Document illisible, merci de scanner en PDF/)).toBeVisible()
    await expect(comptes.getByText('Motif : Document illisible, merci de scanner en PDF.')).toBeVisible()
  })

  await test.step('la transmission d’un dossier sans la liasse exige une dérogation motivée', async () => {
    const { data: req } = await db.from('financing_requests').insert({
      user_id: run.users.intruder.id, company_id: companyId, status: 'offer_selected', total_amount: 5000, duration_months: 36, document_type: 'devis',
    }).select('id').single()
    const { data: offer } = await db.from('offers').insert({
      request_id: req!.id, leaser_name: run.leaser.name, monthly_payment: 155, duration_months: 36, status: 'client_confirmed', selected: true,
    }).select('id').single()
    await admin.goto(`/admin/dossiers/${req!.id}`)
    await expect(admin.getByText(/Pièces manquantes : Liasse fiscale \d{4}$/).first()).toBeVisible()
    await admin.getByRole('button', { name: 'Transmettre quand même' }).click()
    await expect(admin.getByText(/Cochez « Transmettre quand même »/)).toBeVisible()
    const { data: still } = await db.from('offers').select('status').eq('id', offer!.id).single()
    expect(still!.status).toBe('client_confirmed')
    await shot(admin, '42-admin-transmission-bloquee')
  })

  await test.step('le client redépose, l’équipe valide : profil complet ; des relevés en plus ne bloquent rien', async () => {
    await toDo.getByLabel(liasseLabel).setInputFiles({ name: 'liasse-v2.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(comptes.getByText('En vérification')).toBeVisible({ timeout: 45_000 })
    await admin.goto(`/admin/crm/societes/${companyId}`)
    const liasse = admin.getByRole('listitem').filter({ hasText: 'liasse-v2.pdf' })
    await liasse.getByRole('button', { name: 'Valider' }).click()
    await expect(admin.getByText(/Liasse fiscale \d{4} validée\./)).toBeVisible()
    // Pas de dispense sur une pièce en plus : elle n'est pas exigée
    await expect(admin.getByRole('listitem').filter({ hasText: 'Relevés des 3 derniers mois' }).getByRole('button', { name: 'Dispenser cette pièce' })).toHaveCount(0)

    await client.goto('/app/dashboard')
    // Pièce nécessaire validée : le bandeau « Déposer mes pièces » disparaît
    await expect(client.getByText('Bonjour Test')).toBeVisible()
    await expect(client.getByText(/Pièces du dossier :/)).toHaveCount(0)
    await client.goto('/app/compte')
    await expect(client.getByRole('region', { name: 'Progression du profil' }).getByText('1 / 1')).toBeVisible()
    await expect(client.locator('[aria-current="step"]')).toHaveText('Profil complet')
    await bonus.getByLabel('Déposer : Relevés des 3 derniers mois').setInputFiles({ name: 'releves.pdf', mimeType: 'application/pdf', buffer: PDF })
    await expect(banque.getByText('En vérification')).toBeVisible({ timeout: 45_000 })
    await expect(client.locator('[aria-current="step"]')).toHaveText('Profil complet')
  })

  await test.step('l’équipe renseigne l’activité et publie l’analyse ; le client voit l’étape 4 et corrige l’activité', async () => {
    await admin.reload()
    const activity = admin.locator('section').filter({ has: admin.getByRole('heading', { name: 'Activité', exact: true }) })
    await activity.getByRole('button', { name: 'Modifier' }).click()
    await activity.getByLabel('Description').fill('Boulangerie, deux points de vente')
    await activity.getByLabel('Effectif (salariés)').fill('14')
    await activity.getByRole('button', { name: 'Enregistrer l’activité' }).click()
    await expect(activity.getByText('Activité enregistrée.')).toBeVisible()
    const profil = admin.locator('section').filter({ has: admin.getByRole('heading', { name: 'Profil du client' }) })
    await expect(profil.getByText(/étape 2 · Profil complet/)).toBeVisible()
    await profil.getByLabel('Banque').check()
    await profil.getByRole('button', { name: 'Publier l’analyse' }).click()
    await expect(profil.getByText('Publié : le client voit les types de financeur cochés.')).toBeVisible()
    const { data: co } = await db.from('companies').select('profile_criteria, headcount').eq('id', companyId).single()
    expect(co).toMatchObject({ profile_criteria: ['banque'], headcount: 14 })

    await client.reload()
    await expect(client.getByText('Votre profil correspond aux critères de : Banque.')).toBeVisible()
    await expect(client.getByText('Sous réserve d’acceptation du dossier par le financeur.').or(client.getByText("Sous réserve d'acceptation du dossier par le financeur."))).toBeVisible()
    const mine = client.locator('section').filter({ has: client.getByRole('heading', { name: 'Activité', exact: true }) })
    await expect(mine.getByText('Boulangerie, deux points de vente')).toBeVisible()
    await expect(mine.getByText('14 salariés')).toBeVisible()
    await mine.getByRole('button', { name: 'Modifier' }).click()
    await mine.getByLabel('Saisonnalité').fill('Pic en décembre')
    await mine.getByRole('button', { name: 'Enregistrer l’activité' }).click()
    await expect(mine.getByText('Pic en décembre')).toBeVisible()
    await shot(client, '43-mon-profil-etape-4')
  })
})
