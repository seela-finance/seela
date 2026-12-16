import { mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { RS } from '../../lib/status'
import { hashToken } from '../../lib/partner-workflow'
import { requestLabel } from '../../lib/request-label'
import { latestLiasseYear } from '../../lib/pieces'
import { readContext, stagingAdmin, stateFile, type Role } from '../support/staging'

// Lot 4 « Dossier assisté » sur le staging (docs/dossier-assiste.md) : l'équipe crée le dossier après l'appel et invite
// le client, qui rejoint le dossier par son lien et dépose ce qui manque ; l'équipe valide, le dossier part.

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

test('dossier assisté : créé par l’équipe, complété par le client, transmis à la validation de la dernière pièce', async ({ browser }) => {
  test.setTimeout(300_000)
  const run = readContext()
  let shareLink = ''
  const dealId = String(Date.now())
  const db = stagingAdmin()
  // Société propre au run (SIREN unique, source E2E) : l'équipe la retrouve par son SIREN, le client la rejoint
  const siren = `8${randomBytes(4).readUInt32BE(0).toString().padStart(8, '0').slice(-8)}`
  const companyName = `Boulangerie E2E ${run.runId}`
  const { data: company, error } = await db.from('companies')
    .insert({ name: companyName, siren, creation_year: 2015, source: 'E2E' }).select('id').single()
  if (error || !company) throw new Error(`Société : ${error?.message}`)
  const companyId = company.id as string
  const admin = await pageAs(browser, 'admin')
  let requestId = ''

  try {
    await test.step('l’équipe crée le dossier après l’appel et invite le client', async () => {
      await admin.goto('/admin')
      await admin.getByRole('link', { name: 'Nouveau dossier' }).click()
      await expect(admin.getByRole('heading', { name: 'Nouveau dossier' })).toBeVisible()
      // Le devis est lu (faux modèle), puis l'équipe préfère tout saisir à la main : le fichier reste joint
      await admin.getByLabel('Devis reçu').setInputFiles({ name: 'devis-four.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(admin.getByTestId('devis-lu')).toContainText('lu par Claude', { timeout: 60_000 })
      await admin.getByRole('button', { name: 'Saisir à la main' }).click()
      await expect(admin.getByTestId('lignes-devis')).toHaveCount(0)
      await admin.getByLabel('SIREN', { exact: true }).fill(siren)
      await admin.getByLabel('Prénom et nom', { exact: true }).fill('Marie Test')
      await admin.getByLabel('Email', { exact: true }).fill(run.users.assisted.email)
      await admin.getByLabel('Matériel', { exact: true }).fill('Four mixte et chambre de pousse')
      await admin.getByLabel('Montant HT', { exact: true }).fill('140 000')
      // Affaire HubSpot collée : le dossier en garde l'id (HubSpot n'est pas appelé en test, sans jeton)
      await admin.getByLabel('Affaire HubSpot (facultatif)').fill(`https://app.hubspot.com/contacts/149850841/record/0-3/${dealId}`)
      // Au-delà de 100 000 € HT : situation cochée d'office, ses pièces s'ajoutent à la liste
      await expect(admin.getByRole('checkbox', { name: /Montant supérieur à 100 000/ })).toBeChecked()
      await expect(admin.getByTestId('pieces-prevues')).toContainText('Plan de financement')
      await admin.getByText('+ Extrait Kbis').click()
      await expect(admin.getByRole('checkbox', { name: /Lease-back/ })).not.toBeChecked()
      await expect(admin.getByTestId('pieces-prevues')).not.toContainText('Devis ou facture pro forma')
      await shot(admin, '40-admin-nouveau-dossier')
      await admin.getByRole('button', { name: 'Créer et inviter le client' }).click()
      await expect(admin).toHaveURL(/\/admin\/dossiers\/[0-9a-f-]{36}$/, { timeout: 60_000 })
      requestId = admin.url().split('/').pop()!
    })

    await test.step('en base : dossier assisté, pièces demandées, devis validé, invitation envoyée', async () => {
      const { data: request } = await db.from('financing_requests')
        .select('status, user_id, company_id, assisted_at, situations, invited_email, invited_at, total_amount, duration_months, hubspot_deal_id').eq('id', requestId).single()
      expect(request).toMatchObject({ status: RS.draft, user_id: null, company_id: companyId, invited_email: run.users.assisted.email, duration_months: 60, hubspot_deal_id: dealId })
      expect(Number(request!.total_amount)).toBe(140000)
      expect(request!.assisted_at).not.toBeNull()
      expect(request!.invited_at).not.toBeNull()
      expect(request!.situations).toEqual(['gros_montant'])
      const { data: pieces } = await db.from('request_pieces').select('id, kind, source').eq('request_id', requestId).order('created_at')
      expect((pieces ?? []).map(p => p.kind).sort()).toEqual(['devis', 'kbis', 'plan_financement', 'situation'])
      const devis = pieces!.find(p => p.kind === 'devis')!
      const { data: devisDoc } = await db.from('company_documents').select('status, request_id').eq('request_piece_id', devis.id).single()
      expect(devisDoc).toMatchObject({ status: 'validee', request_id: requestId })
    })

    await test.step('la fiche admin : besoin, pièces demandées, prochaine relance', async () => {
      await admin.reload()
      await expect(admin.getByText('Dossier préparé par l’équipe')).toBeVisible()
      await expect(admin.getByTestId('progression-dossier')).toHaveText('1 / 5')
      await expect(admin.getByTestId('prochaine-relance')).toContainText('Relance 1 prévue le')
      await shot(admin, '41-admin-dossier-assiste')
    })

    await test.step('la liste des dossiers le montre « En préparation », dans « À traiter »', async () => {
      const ref = requestLabel({ id: requestId })
      await admin.goto(`/admin?q=${ref}`)
      const line = admin.getByRole('row').filter({ has: admin.getByRole('link', { name: ref }) })
      await expect(line).toHaveCount(1)
      await expect(line).toContainText('En préparation')
      await shot(admin, '41b-admin-liste-en-preparation')
      await admin.goto(`/admin/dossiers/${requestId}`)
    })

    // Le jeton n'existe qu'en clair dans l'email (non envoyé en test) : on en pose un connu sur l'invitation
    const token = randomBytes(24).toString('base64url')
    await db.from('request_invitations').update({ token_hash: hashToken(token) }).eq('request_id', requestId).is('accepted_at', null).is('revoked_at', null)

    const client = await pageAs(browser, 'assisted')
    await test.step('le client ouvre son lien et rejoint le dossier', async () => {
      await client.goto(`/invitation/${token}`)
      await expect(client.getByText(/préparé par notre équipe/)).toBeVisible()
      await shot(client, '42-invitation-dossier-assiste')
      await client.getByRole('button', { name: 'Accéder à mon dossier' }).click()
      await expect(client).toHaveURL(new RegExp(`/app/offres/${requestId}$`), { timeout: 30_000 })
      // Sans société, le client rejoint celle du dossier
      const { data: contacts } = await db.from('contacts').select('company_id').eq('user_id', run.users.assisted.id)
      expect(contacts).toEqual([expect.objectContaining({ company_id: companyId })])
      await expect(client.getByText(/Il reste 4 pièces à déposer/)).toBeVisible()
      await expect(client.getByTestId('progression')).toHaveText('1 / 5')
      // Le parcours de saisie et la soumission directe sont fermés à un dossier préparé par l'équipe
      const res = await client.request.post(`/api/requests/${requestId}/submit`, { data: {} })
      expect(res.status()).toBe(409)
      await shot(client, '43-client-dossier-a-completer')
    })

    await test.step('le client dépose le plan de financement depuis son dossier', async () => {
      await client.getByLabel('Déposer : Plan de financement').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(async () => {
        const { data } = await db.from('company_documents').select('status, request_id, request_piece_id').eq('company_id', companyId).eq('kind', 'plan_financement')
        expect(data).toHaveLength(1)
        expect(data![0]).toMatchObject({ status: 'en_verification', request_id: requestId })
        expect(data![0].request_piece_id).not.toBeNull()
      }).toPass({ timeout: 30_000 })
      await client.reload()
      await expect(client.getByText(/Il reste 3 pièces à déposer/)).toBeVisible()
    })

    await test.step('le client donne son accord à la transmission (lot 5)', async () => {
      await client.getByLabel(/J’autorise everlease à transmettre mon dossier/).check()
      await client.getByRole('button', { name: 'Donner mon accord' }).click()
      // La case disparaît une fois l'accord donné : la page affiche sa date
      await expect(client.getByText(/^Donné le /)).toBeVisible({ timeout: 30_000 })
      const { data } = await db.from('financing_requests').select('consent_at, consent_version, status').eq('id', requestId).single()
      expect(data!.consent_at).not.toBeNull()
      expect(data!.consent_version).toBeTruthy()
      expect(data!.status).toBe(RS.draft)
      await client.reload()
      await expect(client.getByRole('button', { name: 'Donner mon accord' })).toHaveCount(0)
    })

    await test.step('l’équipe dépose les pièces du profil que le client lui a déjà envoyées', async () => {
      await admin.reload()
      // Sur la ligne de la pièce : la liasse attendue et la situation demandée pour ce montant
      await admin.getByLabel(/^Déposer pour le client : .*[Ll]iasse/).first().setInputFiles({ name: 'liasse.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(admin.getByText(/[Ll]iasse fiscale \d{4} : déposée et validée\./)).toBeVisible({ timeout: 60_000 })
      await admin.reload()
      await admin.getByLabel(/^Déposer pour le client : Situation/).setInputFiles({ name: 'situation.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(admin.getByText('Situation comptable intermédiaire : déposée et validée.')).toBeVisible({ timeout: 60_000 })
      // Hors des lignes : « Déposer une pièce reçue » (ici le Kbis, qui répond aussi à la demande de l'équipe)
      await admin.reload()
      await admin.getByRole('button', { name: '+ Déposer une pièce reçue' }).click()
      const form = admin.getByTestId('deposer-piece-recue')
      await form.getByRole('combobox', { name: 'Pièce' }).selectOption('kbis')
      await shot(admin, '43b-admin-piece-recue')
      await form.getByLabel('Fichier de la pièce reçue').setInputFiles({ name: 'kbis.pdf', mimeType: 'application/pdf', buffer: PDF })
      await expect(admin.getByText('Extrait Kbis : déposée et validée.')).toBeVisible({ timeout: 60_000 })

      const { data } = await db.from('company_documents').select('kind, status, period_end, uploaded_by, request_piece_id').eq('company_id', companyId).in('kind', ['liasse', 'situation', 'kbis'])
      expect((data ?? []).map(d => d.kind).sort()).toEqual(['kbis', 'liasse', 'situation'])
      for (const d of data ?? []) expect(d).toMatchObject({ status: 'validee', uploaded_by: run.users.admin.id, request_piece_id: null })
      expect(data!.find(d => d.kind === 'liasse')!.period_end).toBe(`${latestLiasseYear()}-12-31`)
      const { data: events } = await db.from('admin_events').select('action').eq('request_id', requestId).eq('action', 'Pièce déposée par l’équipe')
      expect((events ?? []).length).toBeGreaterThanOrEqual(3)
    })

    await test.step('l’équipe valide la dernière pièce : le dossier est complet et transmis', async () => {
      await admin.reload()
      await expect(admin.getByTestId('progression-dossier')).toHaveText('4 / 5')
      const row = admin.locator('li').filter({ hasText: 'Plan de financement' }).filter({ has: admin.getByRole('button', { name: 'Valider' }) })
      await row.getByRole('button', { name: 'Valider' }).click()
      await expect(async () => {
        const { data } = await db.from('financing_requests').select('status, completed_at').eq('id', requestId).single()
        expect(data!.status).not.toBe(RS.draft)
        expect(data!.completed_at).not.toBeNull()
      }).toPass({ timeout: 60_000 })
      await admin.reload()
      await expect(admin.getByText('Complet').first()).toBeVisible()
      await shot(admin, '44-admin-dossier-complet')
    })

    await test.step('l’équipe crée le lien du financeur et l’envoie elle-même (lot 5)', async () => {
      await admin.getByLabel('Financeur à ajouter').selectOption(run.leaser.id)
      await admin.getByRole('button', { name: '+ Ajouter ce financeur' }).click()
      const row = admin.getByTestId('financeur').filter({ hasText: run.leaser.name })
      await expect(row.getByText('Prêt')).toBeVisible({ timeout: 30_000 })
      // Le financeur sans lien remonte dans « À suivre »
      await admin.goto('/admin/a-suivre')
      await expect(admin.getByTestId('a-suivre').filter({ hasText: companyName }).first()).toBeVisible()
      await shot(admin, '44b-admin-a-suivre')
      await admin.goBack()
      await row.getByRole('button', { name: 'Créer le lien' }).click()
      const url = admin.locator('#share-url')
      await expect(url).toHaveValue(/\/f\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/, { timeout: 30_000 })
      shareLink = await url.inputValue()
      await expect(admin.locator('#share-message')).toHaveValue(new RegExp(shareLink.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
      await shot(admin, '45-admin-lien-financeur')
      await admin.getByRole('button', { name: 'J’ai envoyé le lien' }).click()
      await expect(admin.getByText('Noté : les rappels partent de maintenant.')).toBeVisible({ timeout: 30_000 })
      const { data } = await db.from('request_submissions').select('status, sent_at').eq('request_id', requestId).single()
      expect(data).toMatchObject({ status: 'sent' })
      // Aucun email au financeur
      const { data: mails } = await db.from('email_log').select('recipient').eq('request_id', requestId)
      expect((mails ?? []).some(m => m.recipient.startsWith('leaser-'))).toBe(false)
    })

    await test.step('le financeur ouvre le lien sans compte : le matériel puis la société', async () => {
      const visitor = await browser.newContext({ locale: 'fr-FR' })
      const page = await visitor.newPage()
      await page.goto(new URL(shareLink).pathname)
      await expect(page.getByRole('heading', { name: /Le matériel/ })).toBeVisible()
      await expect(page.getByRole('heading', { name: /La société/ })).toBeVisible()
      await expect(page.getByText('Extrait Kbis')).toBeVisible()
      await expect(page.getByText(`Dossier transmis à ${run.leaser.name}`)).toBeVisible()
      await shot(page, '46-financeur-lien')
      // Faux jeton : même page qu'un lien expiré
      await page.goto(`/f/${new URL(shareLink).pathname.split('/f/')[1].slice(0, -4)}AAAA`)
      await expect(page.getByText('Ce lien n’est plus actif')).toBeVisible()
      await expect(async () => {
        const { data: sub } = await db.from('request_submissions').select('id').eq('request_id', requestId).single()
        const { data: links } = await db.from('share_links').select('id').eq('submission_id', sub!.id)
        const { count } = await db.from('share_link_events').select('id', { count: 'exact', head: true }).in('link_id', (links ?? []).map(l => l.id)).eq('kind', 'open')
        expect(count).toBeGreaterThan(0)
      }).toPass({ timeout: 15_000 })
      await admin.reload()
      await expect(admin.getByTestId('financeur').filter({ hasText: run.leaser.name }).getByText(/Ouvert · \d+ fois/)).toBeVisible()

      // Refus noté : le lien se ferme
      await admin.getByTestId('financeur').filter({ hasText: run.leaser.name }).getByRole('button', { name: 'Noter la réponse' }).click()
      const dialog = admin.getByRole('dialog')
      await dialog.getByRole('radio', { name: /^Refus/ }).check()
      await dialog.getByRole('textbox', { name: 'Motif' }).fill('Hors cible E2E')
      await dialog.getByRole('button', { name: 'Enregistrer' }).click()
      await expect(admin.getByText('Refus noté, lien fermé.')).toBeVisible({ timeout: 30_000 })
      await page.goto(new URL(shareLink).pathname)
      await expect(page.getByText('Ce lien n’est plus actif')).toBeVisible()
      await visitor.close()
    })

    await test.step('côté client, le dossier a quitté la préparation', async () => {
      await client.goto(`/app/offres/${requestId}`)
      await expect(client.getByText(/Il reste .* à déposer/)).toHaveCount(0)
      await client.context().close()
    })
  } finally {
    // Le dossier du client est supprimé par le nettoyage (user_id) ; ses pièces et la société du run ici
    const { data: files } = await db.storage.from('documents').list(`companies/${companyId}/pieces`)
    if (files?.length) await db.storage.from('documents').remove(files.map(f => `companies/${companyId}/pieces/${f.name}`))
    await db.from('company_documents').delete().eq('company_id', companyId)
    if (requestId) {
      for (const table of ['admin_events', 'email_log', 'credit_analyses']) await db.from(table).delete().eq('request_id', requestId)
      await db.from('financing_requests').delete().eq('id', requestId)
    }
    await db.from('contacts').update({ company_id: null }).eq('user_id', run.users.assisted.id)
    await db.from('companies').delete().eq('id', companyId).eq('source', 'E2E')
    await admin.context().close()
  }
})

test('nouveau dossier à partir du devis reçu : lu par Claude, lignes à cocher, références gardées', async ({ browser }) => {
  test.setTimeout(180_000)
  const run = readContext()
  const db = stagingAdmin()
  const siren = `8${randomBytes(4).readUInt32BE(0).toString().padStart(8, '0').slice(-8)}`
  const { data: company, error } = await db.from('companies')
    .insert({ name: `Brasserie E2E ${run.runId}`, siren, creation_year: 2015, source: 'E2E' }).select('id').single()
  if (error || !company) throw new Error(`Société : ${error?.message}`)
  const companyId = company.id as string
  const admin = await pageAs(browser, 'admin')
  let requestId = ''

  try {
    await test.step('le devis déposé est lu et remplit le formulaire', async () => {
      await admin.goto('/admin/dossiers/nouveau')
      await admin.getByLabel('Devis reçu').setInputFiles({ name: 'facture-serveur.pdf', mimeType: 'application/pdf', buffer: PDF })
      // Faux modèle (e2e/support/fake-anthropic.mjs) : une facture de Fournisseur E2E, client La Poste, trois lignes
      await expect(admin.getByTestId('devis-lu')).toContainText('Facture n° DV-E2E-1 du 01/10/2026 · Fournisseur E2E', { timeout: 60_000 })
      await expect(admin.getByLabel('SIREN', { exact: true })).toHaveValue('356000000')
      await expect(admin.getByLabel('Email', { exact: true })).toHaveValue('contact@client-final.test')
      await expect(admin.getByLabel('Matériel', { exact: true })).toHaveValue('Serveur de calcul, Écrans 27 pouces, Installation sur site')
      await expect(admin.getByTestId('montant-lignes')).toHaveText('13 500 €')
      await expect(admin.getByRole('checkbox', { name: /Lease-back/ })).toBeChecked()
      // Une facture en lease-back devient la facture d'origine : le client ne la dépose pas
      await expect(admin.getByTestId('pieces-prevues')).not.toContainText('Facture d’origine')
      await admin.getByRole('checkbox', { name: 'Financer : Installation sur site' }).uncheck()
      await expect(admin.getByTestId('montant-lignes')).toHaveText('12 000 €')
      await expect(admin.getByLabel('Matériel', { exact: true })).toHaveValue('Serveur de calcul, Écrans 27 pouces')
      await expect(admin.getByLabel('Montant HT', { exact: true })).toHaveValue(/^12\s000$/)
      // Le SIREN lu n'est pas celui de la société du run : l'équipe le corrige
      await admin.getByLabel('SIREN', { exact: true }).fill(siren)
      await admin.getByLabel('Prénom et nom', { exact: true }).fill('Paul Test')
      await admin.getByLabel('Email', { exact: true }).fill(`e2e-${run.runId}-devis@everlease.test`)
      // Le registre suit le dernier SIREN saisi, pas celui lu sur le devis
      await expect(admin.getByText('Lecture du registre…')).toHaveCount(0, { timeout: 30_000 })
      await expect(admin.getByText(/LA POSTE/)).toHaveCount(0)
      await shot(admin, '40b-admin-nouveau-dossier-devis-lu')
      await admin.getByRole('button', { name: 'Créer sans inviter' }).click()
      await expect(admin).toHaveURL(/\/admin\/dossiers\/[0-9a-f-]{36}/, { timeout: 60_000 })
      requestId = admin.url().split('/').pop()!.split('?')[0]
    })

    await test.step('en base : lignes du devis, montant des lignes cochées, références, facture d’origine validée', async () => {
      const { data: request } = await db.from('financing_requests')
        .select('company_id, total_amount, document_type, situations, supplier_name, document_number, document_date, invited_at').eq('id', requestId).single()
      expect(request).toMatchObject({ company_id: companyId, document_type: 'facture', supplier_name: 'Fournisseur E2E', document_number: 'DV-E2E-1', document_date: '2026-10-01', invited_at: null })
      expect(Number(request!.total_amount)).toBe(12000)
      expect(request!.situations).toContain('lease_back')
      const { data: lines } = await db.from('line_items').select('description, total_price, selected, equipment_type').eq('request_id', requestId).order('total_price', { ascending: false })
      expect((lines ?? []).map(l => [l.description, Number(l.total_price), l.selected])).toEqual([
        ['Serveur de calcul', 10000, true], ['Écrans 27 pouces', 2000, true], ['Installation sur site', 1500, false],
      ])
      expect(lines![0].equipment_type).toBe('postes-serveurs')
      const { data: piece } = await db.from('request_pieces').select('id').eq('request_id', requestId).eq('kind', 'facture_origine').single()
      const { data: doc } = await db.from('company_documents').select('status').eq('request_piece_id', piece!.id).single()
      expect(doc).toMatchObject({ status: 'validee' })
      // Le fichier temporaire lu par Claude est retiré
      const { data: left } = await db.storage.from('documents').list(`imports/${run.users.admin.id}`)
      expect((left ?? []).filter(f => f.name.endsWith('facture-serveur.pdf'))).toEqual([])
    })

    await test.step('la fiche : le devis joint s’ouvre, un financeur reçoit le lien avant que le dossier soit complet', async () => {
      await admin.goto(`/admin/dossiers/${requestId}`)
      await expect(admin.getByRole('link', { name: 'Ouvrir / télécharger' })).toBeVisible()
      await expect(admin.getByTestId('transmission-incomplet')).toBeVisible()
      await admin.getByLabel('Financeur à ajouter').selectOption(run.leaser.id)
      await admin.getByRole('button', { name: '+ Ajouter ce financeur' }).click()
      const row = admin.getByTestId('financeur').filter({ hasText: run.leaser.name })
      await row.getByRole('button', { name: 'Créer le lien' }).click({ timeout: 30_000 })
      const url = admin.locator('#share-url')
      await expect(url).toHaveValue(/\/f\/[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/, { timeout: 30_000 })
      const link = await url.inputValue()
      await shot(admin, '40c-admin-dossier-devis-financeur')
      const visitor = await browser.newContext({ locale: 'fr-FR' })
      const page = await visitor.newPage()
      await page.goto(new URL(link).pathname)
      await expect(page.getByRole('heading', { name: /Le matériel/ })).toBeVisible()
      await expect(page.getByText('Ce lien n’est plus actif')).toHaveCount(0)
      await visitor.close()
    })
  } finally {
    const { data: files } = await db.storage.from('documents').list(`companies/${companyId}/pieces`)
    if (files?.length) await db.storage.from('documents').remove(files.map(f => `companies/${companyId}/pieces/${f.name}`))
    await db.from('company_documents').delete().eq('company_id', companyId)
    if (requestId) {
      for (const table of ['admin_events', 'email_log', 'credit_analyses']) await db.from(table).delete().eq('request_id', requestId)
      const { data: subs } = await db.from('request_submissions').select('id').eq('request_id', requestId)
      const subIds = (subs ?? []).map(x => x.id)
      if (subIds.length) {
        const { data: links } = await db.from('share_links').select('id').in('submission_id', subIds)
        if (links?.length) await db.from('share_link_events').delete().in('link_id', links.map(l => l.id))
        await db.from('share_links').delete().in('submission_id', subIds)
        await db.from('request_submissions').delete().in('id', subIds)
      }
      await db.from('financing_requests').delete().eq('id', requestId)
    }
    await db.from('companies').delete().eq('id', companyId).eq('source', 'E2E')
    await admin.context().close()
  }
})
