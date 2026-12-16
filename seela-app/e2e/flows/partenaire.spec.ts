import { mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { OS, RS } from '../../lib/status'
import { hashToken } from '../../lib/partner-workflow'
import { readContext, stagingAdmin, stateFile, type Role } from '../support/staging'

// Parcours distributeur sur le staging (docs/parcours-distributeur.md) : le partenaire envoie le dossier de son client
// (devis, ou demande rapide SIREN et montant), notre équipe le vérifie puis invite le client, le client le rejoint
// par son lien et choisit l'offre, l'équipe démarre le contrat, le partenaire suit sur sa fiche dossier.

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

test('distributeur : dossier vérifié par l’équipe avant l’invitation, demande rapide, choix du client, contrat et suivi', async ({ browser }) => {
  test.setTimeout(300_000)
  const run = readContext()
  const db = stagingAdmin()
  const partner = await pageAs(browser, 'partner')
  // Client lu sur le faux devis (e2e/support/fake-anthropic.mjs) : SIRET réel de La Poste, retrouvé au registre public
  const clientSiren = '356000000'

  try {
    await test.step('le partenaire voit « Mes clients » et monte le dossier', async () => {
      await partner.goto('/app/partenaire')
      await expect(partner.getByRole('heading', { name: 'Mes clients' })).toBeVisible()
      // Menu épuré du partenaire : « Mes clients » et « Nouveau dossier client », pas d'offres ni de contrats
      await expect(partner.getByRole('link', { name: 'Offres' })).toHaveCount(0)
      await partner.getByRole('link', { name: 'Déposer un devis' }).first().click()
      await expect(partner).toHaveURL(/\/app\/nouveau/)
      const analyze = partner.getByRole('button', { name: 'Analyser le document' })
      await expect(async () => {
        await partner.locator('input[type="file"]').setInputFiles({ name: 'devis-client.pdf', mimeType: 'application/pdf', buffer: PDF })
        await expect(analyze).toBeEnabled({ timeout: 1_000 })
      }).toPass({ timeout: 60_000 })
      await analyze.click()
      await partner.getByRole('button', { name: 'Non, c’est bien un devis' }).or(partner.getByRole('button', { name: "Non, c'est bien un devis" })).click()
      await partner.getByRole('row', { name: /Installation sur site/ }).getByRole('checkbox').uncheck()
      await partner.getByRole('button', { name: 'Continuer' }).click()
      await partner.getByRole('button', { name: '36 mois' }).click()
      await partner.getByRole('button', { name: 'Continuer' }).click()
    })

    await test.step('étape « Votre client » : société et email lus sur le devis, modifiables', async () => {
      const send = partner.getByRole('button', { name: 'Envoyer le dossier à everlease' })
      // Pré-remplis depuis le devis : la société retrouvée au registre et l'email du client
      await expect(partner.getByText(/la poste/i).first()).toBeVisible({ timeout: 20_000 })
      await expect(partner.getByText('Société lue sur le devis')).toBeVisible()
      await expect(partner.getByLabel('Email de votre interlocuteur')).toHaveValue('contact@client-final.test')
      // Changer de société : la recherche par nom revient, puis on reprend la même
      await partner.getByRole('button', { name: 'Changer' }).click()
      await expect(send).toBeDisabled()
      await partner.getByLabel('Société cliente').fill('356000000')
      await partner.getByRole('listbox').getByRole('button').first().click()
      await partner.getByLabel('Email de votre interlocuteur').fill(run.users.invitee.email)
      await shot(partner, '30-partenaire-votre-client')
      await send.click()
      await expect(partner).toHaveURL(/\/app\/partenaire\?envoye=/, { timeout: 60_000 })
      await expect(partner.getByText(/transmis à everlease/)).toBeVisible()
      await expect(partner.getByText('En cours d’analyse').first()).toBeVisible()
    })

    const requestId = new URL(partner.url()).searchParams.get('envoye')!
    const { data: partnerContact } = await db.from('contacts').select('company_id').eq('user_id', run.users.partner.id).single()

    await test.step('le dossier arrive chez l’équipe, en préparation : rien n’est parti chez le client', async () => {
      const { data: request } = await db.from('financing_requests')
        .select('status, user_id, partner_company_id, client_joined_at, assisted_at, invited_email, invited_at, companies ( siren )').eq('id', requestId).single()
      expect(request).toMatchObject({ status: RS.draft, user_id: null, partner_company_id: partnerContact!.company_id, client_joined_at: null, invited_email: run.users.invitee.email, invited_at: null })
      expect(request!.assisted_at).not.toBeNull()
      expect((request as unknown as { companies: { siren: string } }).companies.siren).toBe(clientSiren)
      const [{ data: invitations }, { data: offers }, { data: pieces }] = await Promise.all([
        db.from('request_invitations').select('id').eq('request_id', requestId),
        db.from('offers').select('id').eq('request_id', requestId),
        db.from('request_pieces').select('kind').eq('request_id', requestId),
      ])
      expect(invitations).toHaveLength(0)
      expect(offers).toHaveLength(0)
      // Le devis est déjà là : il n'est pas redemandé au client
      expect((pieces ?? []).map(p => p.kind)).not.toContain('devis')
    })

    await test.step('le partenaire ouvre la fiche de son dossier depuis « Mes clients »', async () => {
      await partner.getByRole('link', { name: /la poste/i }).first().click()
      await expect(partner).toHaveURL(new RegExp(`/app/partenaire/${requestId}$`))
      await expect(partner.getByText('Analyse par everlease')).toBeVisible()
      await expect(partner.getByText(/Notre équipe vérifie le dossier/)).toBeVisible()
      expect(await partner.content()).not.toMatch(/Grenke|Leaser E2E/)
      await shot(partner, '31-partenaire-fiche-dossier')
    })

    await test.step('demande rapide : SIREN et montant, sans devis', async () => {
      await partner.goto('/app/partenaire')
      await partner.getByRole('link', { name: 'Demande rapide' }).first().click()
      await expect(partner).toHaveURL(/\/app\/partenaire\/demande$/)
      const send = partner.getByRole('button', { name: 'Envoyer la demande à everlease' })
      await expect(send).toBeDisabled()
      await partner.getByLabel('Société cliente (nom ou SIREN)').fill(clientSiren)
      await partner.getByRole('listbox').getByRole('button').first().click()
      await partner.getByLabel('Email de votre interlocuteur').fill(run.users.invitee.email)
      await partner.getByLabel('Matériel').fill('Four mixte E2E')
      await partner.getByLabel('Montant financé (€ HT)').fill('25 000')
      await partner.getByRole('radio', { name: '48 mois' }).click()
      await shot(partner, '30b-partenaire-demande-rapide')
      await send.click()
      await expect(partner).toHaveURL(/\/app\/partenaire\?envoye=/, { timeout: 60_000 })
      const quickId = new URL(partner.url()).searchParams.get('envoye')!
      const { data: quick } = await db.from('financing_requests')
        .select('status, user_id, total_amount, duration_months, asset_label, assisted_at, partner_company_id, line_items ( description, total_price )').eq('id', quickId).single()
      expect(quick).toMatchObject({ status: RS.draft, user_id: null, duration_months: 48, asset_label: 'Four mixte E2E', partner_company_id: partnerContact!.company_id })
      expect(Number(quick!.total_amount)).toBe(25000)
      expect(quick!.assisted_at).not.toBeNull()
      const { data: pieces } = await db.from('request_pieces').select('kind').eq('request_id', quickId)
      expect((pieces ?? []).map(p => p.kind)).toContain('devis')
    })

    await test.step('l’équipe voit le dossier à vérifier, puis invite le client', async () => {
      const admin = await pageAs(browser, 'admin')
      await admin.goto('/admin/a-suivre')
      await expect(admin.getByText('Dossier distributeur à vérifier').first()).toBeVisible()
      await admin.goto(`/admin/dossiers/${requestId}`)
      await expect(admin.getByText('Dossier apporté par un distributeur')).toBeVisible()
      await admin.getByRole('button', { name: 'Envoyer l’invitation' }).click()
      await expect(admin.getByText(/Invitation envoyée à/)).toBeVisible({ timeout: 30_000 })
      await admin.context().close()
      const { data } = await db.from('financing_requests').select('invited_at').eq('id', requestId).single()
      expect(data!.invited_at).not.toBeNull()
      await partner.goto(`/app/partenaire/${requestId}`)
      await expect(partner.getByText('En attente du client').first()).toBeVisible()
    })

    // Le jeton n'existe qu'en clair dans l'email (non envoyé en test) : on en pose un connu sur l'invitation
    const token = randomBytes(24).toString('base64url')
    await db.from('request_invitations').update({ token_hash: hashToken(token) }).eq('request_id', requestId).is('accepted_at', null).is('revoked_at', null)

    await test.step('un autre compte ne peut pas utiliser le lien', async () => {
      const intruder = await pageAs(browser, 'intruder')
      await intruder.goto(`/invitation/${token}`)
      await expect(intruder.getByText(/Ce dossier est réservé à/)).toBeVisible()
      const res = await intruder.request.post('/api/invitations/accept', { data: { token } })
      expect(res.status()).toBe(403)
      await intruder.context().close()
    })

    const invitee = await pageAs(browser, 'invitee')
    await test.step('le client invité rejoint le dossier', async () => {
      await invitee.goto(`/invitation/${token}`)
      expect(await invitee.content()).not.toMatch(/Grenke|Leaser E2E/)
      await shot(invitee, '32-invitation-client')
      await invitee.getByRole('button', { name: 'Accéder à mon dossier' }).click()
      await expect(invitee).toHaveURL(new RegExp(`/app/offres/${requestId}$`), { timeout: 30_000 })
      const { data } = await db.from('financing_requests').select('user_id, client_joined_at').eq('id', requestId).single()
      expect(data!.user_id).toBe(run.users.invitee.id)
      expect(data!.client_joined_at).not.toBeNull()
    })

    // Pièces validées et accord du client couverts par le parcours « dossier assisté » : on se place au dossier complet,
    // une offre indicative calculée pour le financeur du run
    const { data: offer } = await db.from('offers').insert({
      request_id: requestId, leaser_name: run.partnerLeaser.name, public_name: 'Financeur A · Banque', monthly_payment: 372, duration_months: 36, status: OS.indicative, source: 'manual',
    }).select('id, monthly_payment').single()
    await db.from('financing_requests').update({ status: RS.offers_available, completed_at: new Date().toISOString() }).eq('id', requestId)

    await test.step('le partenaire voit l’offre à valider par son client, financeur anonyme', async () => {
      await partner.goto('/app/partenaire')
      await expect(partner.getByText('Offre à valider par le client').first()).toBeVisible()
      await expect(partner.getByText(/372\s€\s\/\smois/).first()).toBeVisible()
      expect(await partner.content()).not.toMatch(/Grenke|Leaser E2E/)
      await shot(partner, '31-partenaire-mes-clients')
    })

    await test.step('le partenaire ne choisit pas l’offre à la place du client', async () => {
      // Le dossier appartient au client depuis qu'il l'a rejoint : le partenaire n'y a plus la main
      const res = await partner.request.post(`/api/offers/${offer!.id}/confirm`)
      expect([403, 404]).toContain(res.status())
    })

    await test.step('le client choisit son offre', async () => {
      const res = await invitee.request.post(`/api/offers/${offer!.id}/confirm`)
      expect(res.ok()).toBe(true)
      const { data } = await db.from('financing_requests').select('status').eq('id', requestId).single()
      expect(data!.status).toBe(RS.offer_selected)
    })

    await test.step('l’onboarding du client invité ne lui laisse pas changer de société', async () => {
      // Le compte de test est créé onboarding terminé : on le remet au départ, comme un vrai compte tout neuf
      const { data: inviteeContact } = await db.from('contacts').select('company_id').eq('user_id', run.users.invitee.id).single()
      await db.from('companies').update({ onboarding_completed: false }).eq('id', inviteeContact!.company_id)
      await invitee.goto('/app/onboarding')
      await invitee.getByRole('button', { name: 'Continuer' }).click({ timeout: 20_000 })
      await expect(invitee.getByText('Votre fournisseur a préparé ce dossier pour cette société')).toBeVisible()
      await expect(invitee.getByText(/la poste/i).first()).toBeVisible()
      await expect(invitee.getByPlaceholder('Nom de société ou SIREN')).toHaveCount(0)
      await shot(invitee, '37-onboarding-verrouille')
      await invitee.getByRole('button', { name: 'Continuer' }).click()
      await expect(invitee.getByRole('heading', { name: 'Qui êtes-vous ?' })).toBeVisible()
    })

    await test.step('le lien ne sert qu’une fois', async () => {
      const intruder = await pageAs(browser, 'intruder')
      const res = await intruder.request.post('/api/invitations/accept', { data: { token } })
      expect(res.status()).toBe(409)
      await intruder.context().close()
    })

    await test.step('l’équipe démarre le contrat ; le partenaire voit la fin du contrat', async () => {
      // Validation et réponse du financeur couvertes par le parcours client : on se place directement à « accepté »
      await db.from('offers').update({ status: OS.leaser_confirmed }).eq('id', offer!.id)
      await db.from('financing_requests').update({ status: RS.leaser_confirmed }).eq('id', requestId)
      const admin = await pageAs(browser, 'admin')
      await admin.goto(`/admin/dossiers/${requestId}`)
      await expect(admin.getByText('Apporté par', { exact: true })).toBeVisible()
      await admin.getByLabel('Date de démarrage').fill('2026-12-01')
      await admin.getByRole('button', { name: 'Passer en contrat actif' }).click()
      // Le dossier passe en « actif » : le formulaire disparaît et la fiche affiche la date de début
      await expect(admin.getByText('Début du contrat')).toBeVisible()
      const { data } = await db.from('financing_requests').select('status, contract_start_date').eq('id', requestId).single()
      expect(data).toMatchObject({ status: RS.active, contract_start_date: '2026-12-01' })

      await partner.goto(`/app/partenaire/${requestId}`)
      await expect(partner.getByText('Contrat actif').first()).toBeVisible()
      await expect(partner.getByText(/01 déc\.? 2029/)).toBeVisible()
      await partner.goto('/app/partenaire')
      await expect(partner.getByText('Contrat actif').first()).toBeVisible()
      await expect(partner.getByText(/01 déc\.? 2029/)).toBeVisible()
      await shot(partner, '33-partenaire-contrat-actif')

      const { data: partnerCompany } = await db.from('contacts').select('company_id').eq('user_id', run.users.partner.id).single()
      await admin.goto(`/admin/crm/societes/${partnerCompany!.company_id}`)
      await expect(admin.getByText('Partenaire distributeur')).toBeVisible()
      await shot(admin, '34-admin-partenaire')

      // Onglet « Partenaires » : le distributeur du run, avec son contrat actif
      await admin.goto('/admin/partenaires')
      const row = admin.getByRole('row').filter({ hasText: run.companyName })
      await expect(row).toBeVisible()
      await expect(row.getByRole('cell').nth(4)).toHaveText('1')
      await shot(admin, '35-admin-partenaires')

      // Onglet « Acquisition » : le client apporté par le partenaire compte dans le canal « Partenaire distributeur »
      await admin.goto('/admin/acquisition?periode=30')
      const channel = admin.getByRole('row').filter({ hasText: 'Partenaire distributeur' })
      await expect(channel).toBeVisible()
      expect(Number(await channel.getByRole('cell').nth(5).innerText())).toBeGreaterThanOrEqual(1)
      await shot(admin, '36-admin-acquisition')
      await admin.context().close()
    })
  } finally {
    // Société cliente créée par l'envoi (source « Partenaire distributeur ») : le nettoyage ne la connaît pas
    const ids = ((await db.from('financing_requests').select('id').eq('partner_company_id', (await db.from('contacts').select('company_id').eq('user_id', run.users.partner.id).single()).data?.company_id ?? '')).data ?? []).map(r => r.id as string)
    for (const table of ['admin_events', 'email_log', 'credit_analyses']) await db.from(table).delete().in('request_id', ids)
    await db.from('financing_requests').delete().eq('partner_company_id', (await db.from('contacts').select('company_id').eq('user_id', run.users.partner.id).single()).data?.company_id ?? '')
    await db.from('companies').delete().eq('siren', clientSiren).eq('source', 'Partenaire distributeur')
  }
})
