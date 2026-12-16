import { mkdirSync } from 'node:fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { readContext, stagingAdmin, stateFile, type Role } from '../support/staging'

// Plusieurs devis par dossier (cadrage validé par Louis le 16/12/2026, cas L'Appart Fitness) sur le staging.
// Le faux modèle (e2e/support/fake-anthropic.mjs) lit toujours la même facture : Fournisseur E2E, 3 lignes, 13 500 € HT.
// Migration requise : supabase/migrations/20261217120000_request_quotes.sql.

const SCREENS = 'test-results/screens'
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')
const MONEY = (s: string) => new RegExp(s.replace(/ /g, '[\\s\\u202f\\u00a0]'))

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

test('client : un deuxième devis dans le même brouillon, lu par Claude, puis retiré', async ({ browser }) => {
  test.setTimeout(180_000)
  const run = readContext()
  const db = stagingAdmin()
  const clientId = run.users.client.id
  // Brouillon propre au test, avec son premier document déjà déposé chez le client
  const path = `${clientId}/${Date.now()}-devis-1.pdf`
  await db.storage.from('documents').upload(path, PDF, { contentType: 'application/pdf' })
  const { data: { publicUrl } } = db.storage.from('documents').getPublicUrl(path)
  const { data: draft, error } = await db.from('financing_requests')
    .insert({ user_id: clientId, status: 'draft', document_url: publicUrl, document_type: 'facture' }).select('id').single()
  if (error || !draft) throw new Error(`Brouillon : ${error?.message}`)
  const requestId = draft.id as string
  const client = await pageAs(browser, 'client')

  try {
    await test.step('le premier devis est lu, puis un deuxième s’ajoute sous le premier', async () => {
      await client.goto(`/app/nouveau?request=${requestId}`)
      await expect(client.getByText('Serveur de calcul').first()).toBeVisible({ timeout: 60_000 })
      await expect(client.getByText(MONEY('Total sélectionné : 13 500'))).toBeVisible()
      await client.getByLabel('Fichier du devis à ajouter').setInputFiles({ name: 'devis-2.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(client.getByRole('region', { name: 'Devis 2' })).toBeVisible({ timeout: 60_000 })
      await expect(client.getByText(MONEY('Total sélectionné : 27 000'))).toBeVisible()
      await shot(client, '60-client-deux-devis')
    })

    await test.step('en base : deux devis, chaque ligne rattachée au sien, montant du brouillon', async () => {
      const { data: quotes } = await db.from('request_quotes').select('id, position, supplier_name, document_path').eq('request_id', requestId).order('position')
      expect((quotes ?? []).map(q => [q.position, q.supplier_name])).toEqual([[0, 'Fournisseur E2E'], [1, 'Fournisseur E2E']])
      expect(quotes![0].document_path).toBe(path)
      const { data: lines } = await db.from('line_items').select('quote_id').eq('request_id', requestId)
      expect((lines ?? []).filter(l => l.quote_id === quotes![0].id)).toHaveLength(3)
      expect((lines ?? []).filter(l => l.quote_id === quotes![1].id)).toHaveLength(3)
      const { data: request } = await db.from('financing_requests').select('total_amount').eq('id', requestId).single()
      expect(Number(request!.total_amount)).toBe(27000)
    })

    await test.step('retirer le deuxième devis : ses lignes et son fichier partent', async () => {
      const { data: second } = await db.from('request_quotes').select('document_path').eq('request_id', requestId).eq('position', 1).single()
      await client.getByRole('region', { name: 'Devis 2' }).getByRole('button', { name: 'Retirer ce devis' }).click()
      await expect(client.getByRole('region', { name: 'Devis 2' })).toHaveCount(0, { timeout: 30_000 })
      await expect(client.getByText(MONEY('Total sélectionné : 13 500'))).toBeVisible()
      const { data: quotes } = await db.from('request_quotes').select('id').eq('request_id', requestId)
      expect(quotes ?? []).toHaveLength(1)
      const folder = second!.document_path!.split('/')
      const { data: left } = await db.storage.from('documents').list(folder[0])
      expect((left ?? []).some(f => f.name === folder[1])).toBe(false)
    })
  } finally {
    const { data: quotes } = await db.from('request_quotes').select('document_path').eq('request_id', requestId)
    const paths = [path, ...((quotes ?? []).map(q => q.document_path).filter(Boolean) as string[])]
    await db.storage.from('documents').remove(paths)
    await db.from('financing_requests').delete().eq('id', requestId)
    await client.context().close()
  }
})

test('équipe : ajouter un devis, l’écarter puis le réintégrer, et le montrer au financeur', async ({ browser }) => {
  test.setTimeout(240_000)
  const run = readContext()
  const db = stagingAdmin()
  // Dossier transmis du client de test : un premier devis (sans fichier) à 20 000 € HT
  const { data: request, error } = await db.from('financing_requests').insert({
    user_id: run.users.client.id, status: 'submitted', document_type: 'facture', duration_months: 36, periodicite: 'mensuelle',
    supplier_name: 'Fournisseur A', document_number: 'A-1', total_amount: 20000, notes: `E2E ${run.runId} devis multiples`,
  }).select('id').single()
  if (error || !request) throw new Error(`Dossier : ${error?.message}`)
  const requestId = request.id as string
  await db.from('line_items').insert({ request_id: requestId, description: 'Four à sole', quantity: 1, unit_price: 20000, total_price: 20000, selected: true })
  const admin = await pageAs(browser, 'admin')
  const amount = admin.getByTestId('montant-retenu')

  try {
    await test.step('l’équipe ajoute un deuxième devis : Claude le lit, le montant suit', async () => {
      await admin.goto(`/admin/dossiers/${requestId}`)
      await expect(amount).toHaveText(MONEY('20 000,00'))
      await admin.getByLabel('Fichier du devis à ajouter au dossier').setInputFiles({ name: 'devis-eleiko.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(admin.getByText(/ajouté : 3 lignes lues/)).toBeVisible({ timeout: 90_000 })
      await admin.reload()
      await expect(admin.getByText('Devis du dossier (2)')).toBeVisible()
      await expect(amount).toHaveText(MONEY('33 500,00'))
      await shot(admin, '61-admin-devis-du-dossier')
    })

    await test.step('en base : devis rangé sous le dossier, montant recalculé, journal', async () => {
      const { data: quotes } = await db.from('request_quotes').select('id, position, supplier_name, document_path').eq('request_id', requestId).order('position')
      expect((quotes ?? []).map(q => q.supplier_name)).toEqual(['Fournisseur A', 'Fournisseur E2E'])
      expect(quotes![1].document_path).toMatch(new RegExp(`^quotes/${requestId}/`))
      const { data: req } = await db.from('financing_requests').select('total_amount, supplier_name').eq('id', requestId).single()
      expect(Number(req!.total_amount)).toBe(33500)
      expect(req!.supplier_name).toBe('Fournisseur A')
      const { data: events } = await db.from('admin_events').select('action').eq('request_id', requestId).eq('action', 'Devis ajouté au dossier')
      expect(events ?? []).toHaveLength(1)
    })

    await test.step('écarter le devis ajouté (motif), puis le réintégrer', async () => {
      const second = admin.getByTestId('devis-du-dossier').nth(1)
      await second.getByRole('button', { name: 'Écarter ce devis' }).click()
      await second.getByLabel('Motif (journal interne)').fill('Matériel refusé par le financeur')
      await second.getByRole('button', { name: 'Écarter', exact: true }).click()
      await expect(admin.getByText(/écarté\. Montant du dossier/)).toBeVisible({ timeout: 60_000 })
      await admin.reload()
      await expect(amount).toHaveText(MONEY('20 000,00'))
      await expect(admin.getByTestId('devis-du-dossier').nth(1)).toContainText('Motif : Matériel refusé par le financeur')
      const { data: lines } = await db.from('line_items').select('selected, request_quotes!inner(position)').eq('request_id', requestId).eq('request_quotes.position', 1)
      expect((lines ?? []).every(l => l.selected === false)).toBe(true)
      await admin.getByTestId('devis-du-dossier').nth(1).getByRole('button', { name: 'Réintégrer' }).click()
      await expect(admin.getByText(/réintégré\. Montant du dossier/)).toBeVisible({ timeout: 60_000 })
      await admin.reload()
      await expect(amount).toHaveText(MONEY('33 500,00'))
    })

    await test.step('décocher une ligne : le montant du dossier baisse', async () => {
      await admin.getByRole('checkbox', { name: 'Financer : Installation sur site' }).uncheck()
      await expect.poll(async () => {
        const { data } = await db.from('financing_requests').select('total_amount').eq('id', requestId).single()
        return Number(data!.total_amount)
      }, { timeout: 60_000 }).toBe(32000)
    })

    await test.step('le lien financeur montre les deux fournisseurs et le devis ajouté', async () => {
      await admin.reload()
      await admin.getByLabel('Financeur à ajouter').selectOption(run.leaser.id)
      await admin.getByRole('button', { name: '+ Ajouter ce financeur' }).click()
      const row = admin.getByTestId('financeur').filter({ hasText: run.leaser.name })
      await row.getByRole('button', { name: 'Créer le lien' }).click({ timeout: 30_000 })
      const url = admin.locator('#share-url')
      await expect(url).toHaveValue(/\/f\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/, { timeout: 30_000 })
      const visitor = await browser.newContext({ locale: 'fr-FR' })
      const page = await visitor.newPage()
      await page.goto(new URL(await url.inputValue()).pathname)
      await expect(page.getByText('Fournisseur A, Fournisseur E2E')).toBeVisible()
      await expect(page.locator('#materiel')).toContainText('Facture n° DV-E2E-1 · Fournisseur E2E')
      await shot(page, '62-financeur-deux-devis')
      await visitor.close()
    })
  } finally {
    const { data: quotes } = await db.from('request_quotes').select('document_path').eq('request_id', requestId)
    const paths = (quotes ?? []).map(q => q.document_path).filter(Boolean) as string[]
    if (paths.length) await db.storage.from('documents').remove(paths)
    await db.from('financing_requests').delete().eq('id', requestId)
    await admin.context().close()
  }
})
