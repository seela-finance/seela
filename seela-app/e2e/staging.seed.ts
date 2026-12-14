import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { test as setup, expect } from '@playwright/test'
import { AUTH_DIR, CONTEXT_FILE, stagingAdmin, stateFile, testEmail, type Role, type RunContext } from './support/staging'
import { requiredSlots } from '../lib/pieces'

// Crée les comptes éphémères du run (mots de passe aléatoires, jamais écrits ni affichés)
// et un leaser de test réservé au client du run, puis connecte chaque compte par la vraie page /auth.
setup('comptes et leaser de test sur staging', async ({ browser }) => {
  setup.setTimeout(180_000)
  const db = stagingAdmin()
  const runId = randomBytes(5).toString('hex')
  const companyName = `Société E2E ${runId}`
  const roles: Role[] = ['client', 'admin', 'intruder', 'member', 'partner', 'invitee', 'assisted']
  const users = {} as RunContext['users']
  const passwords = {} as Record<Role, string>

  for (const role of roles) {
    const email = testEmail(runId, role)
    passwords[role] = randomBytes(24).toString('base64url')
    const { data, error } = await db.auth.admin.createUser({ email, password: passwords[role], email_confirm: true })
    if (error || !data.user) throw new Error(`Création du compte ${role} : ${error?.message}`)
    users[role] = { id: data.user.id, email }
    // Sans société : il rejoint celle du dossier que l'équipe lui a préparé
    if (role === 'assisted') {
      const { error: contactError } = await db.from('contacts').upsert({ user_id: data.user.id, email, first_name: 'Test', last_name: role }, { onConflict: 'user_id' })
      if (contactError) throw new Error(`Contact ${role} : ${contactError.message}`)
      continue
    }

    // Société propre à chaque compte (SIREN unique par run : un SIREN partagé rattacherait les comptes entre eux)
    const { data: company, error: companyError } = await db.from('companies').insert({
      name: role === 'client' ? companyName : `${companyName} (${role})`,
      siren: `9${randomBytes(4).readUInt32BE(0).toString().padStart(8, '0').slice(-8)}`,
      creation_year: 2015,
      onboarding_completed: true,
      source: 'E2E',
      // Distributeur partenaire activé (parcours distributeur, migration 20261118090000)
      ...(role === 'partner' ? { partner_enabled: true } : {}),
    }).select('id').single()
    if (companyError || !company) throw new Error(`Société ${role} : ${companyError?.message}`)
    const { error: contactError } = await db.from('contacts').upsert(
      { user_id: data.user.id, email, first_name: 'Test', last_name: role, company_id: company.id },
      { onConflict: 'user_id' },
    )
    if (contactError) throw new Error(`Contact ${role} : ${contactError.message}`)
  }

  const { error: adminError } = await db.from('admins').insert({ user_id: users.admin.id, name: 'Admin E2E' })
  if (adminError) throw new Error(`Admin : ${adminError.message}`)

  // Le matching ne propose un leaser de test qu'à son compte : les autres clients ne le voient pas
  const coefficient = 0.031
  const leaserName = `Leaser E2E ${runId}`
  const { data: leaser, error: leaserError } = await db
    .from('leasers')
    .insert({
      name: leaserName,
      is_active: true,
      test_user_id: users.client.id,
      referent_name: 'Référent E2E',
      referent_email: `leaser-${runId}@everlease.test`,
      min_amount: 1000,
      max_amount: 500000,
      periodicites: ['mensuelle'],
    })
    .select('id')
    .single()
  if (leaserError || !leaser) throw new Error(`Leaser : ${leaserError?.message}`)

  for (const [table, row] of [
    ['leaser_equipment_categories', { category: 'Informatique' }],
    ['leaser_financing_types', { financing_type: 'leasing' }],
    ['leaser_financing_types', { financing_type: 'lease_back' }],
    // Barème : 3,1 % par mois sur 36 mois, de 0 € sans plafond ; informatique et affichage financés
    ['leaser_rate_grid', { amount_min: 0, amount_max: null, duration_months: 36, coefficient_pct: coefficient * 100 }],
    ['leaser_eligibility', { equipment_family: 'informatique', equipment_type: null, status: 'yes' }],
    ['leaser_eligibility', { equipment_family: 'audiovisuel', equipment_type: null, status: 'yes' }],
  ] as const) {
    const { error } = await db.from(table).insert({ leaser_id: leaser.id, ...row })
    if (error) throw new Error(`${table} : ${error.message}`)
  }

  // Même barème, réservé au partenaire : ses dossiers clients reçoivent une offre de test
  const partnerLeaserName = `Leaser E2E partenaire ${runId}`
  const { data: partnerLeaser, error: partnerLeaserError } = await db.from('leasers').insert({
    name: partnerLeaserName, is_active: true, test_user_id: users.partner.id, referent_name: 'Référent E2E',
    referent_email: `leaser-p-${runId}@everlease.test`, min_amount: 1000, max_amount: 500000, periodicites: ['mensuelle'],
  }).select('id').single()
  if (partnerLeaserError || !partnerLeaser) throw new Error(`Leaser partenaire : ${partnerLeaserError?.message}`)
  for (const [table, row] of [
    ['leaser_financing_types', { financing_type: 'leasing' }],
    ['leaser_financing_types', { financing_type: 'lease_back' }],
    ['leaser_rate_grid', { amount_min: 0, amount_max: null, duration_months: 36, coefficient_pct: coefficient * 100 }],
    ['leaser_eligibility', { equipment_family: 'informatique', equipment_type: null, status: 'yes' }],
    ['leaser_eligibility', { equipment_family: 'audiovisuel', equipment_type: null, status: 'yes' }],
  ] as const) {
    const { error } = await db.from(table).insert({ leaser_id: partnerLeaser.id, ...row })
    if (error) throw new Error(`${table} (partenaire) : ${error.message}`)
  }

  // Pièces du dossier validées pour le client du run : le parcours principal transmet au financeur sans dérogation
  const { data: clientContact } = await db.from('contacts').select('company_id').eq('user_id', users.client.id).single()
  const { data: clientCompany } = await db.from('companies').select('creation_year').eq('id', clientContact!.company_id).single()
  for (const s of requiredSlots({ creation_year: clientCompany?.creation_year ?? null }, 'dossier')) {
    const { error } = await db.from('company_documents').insert({
      company_id: clientContact!.company_id, kind: s.kind, status: 'validee', path: `${users.client.id}/pieces/seed-${s.key}.pdf`,
      period_end: s.year ? `${s.year}-12-31` : null,
      file_name: `seed-${s.key}.pdf`, mime_type: 'application/pdf', size_bytes: 1, uploaded_by: users.client.id, reviewed_by: users.admin.id, reviewed_at: new Date().toISOString(),
    })
    if (error) throw new Error(`Pièce ${s.key} : ${error.message}`)
  }

  mkdirSync(AUTH_DIR, { recursive: true })
  const context: RunContext = {
    runId, companyName, users,
    leaser: { id: leaser.id, name: leaserName, coefficient },
    partnerLeaser: { id: partnerLeaser.id, name: partnerLeaserName },
  }
  writeFileSync(CONTEXT_FILE, JSON.stringify(context, null, 2))

  for (const role of roles) {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await page.goto('/auth')
    await page.locator('input[type="email"]').fill(users[role].email)
    await page.locator('input[type="password"]').first().fill(passwords[role])
    await page.locator('button[type="submit"]').click()
    await expect(page).toHaveURL(/\/app\/(dashboard|partenaire|onboarding)/, { timeout: 60_000 })
    await ctx.storageState({ path: stateFile(role) })
    await ctx.close()
  }
  // La première connexion passe par l'onboarding, qui rattache le compte à une fiche provisoire (domaine de l'email,
  // partagée entre les runs) : le client du dossier assisté repart sans société
  await db.from('contacts').update({ company_id: null }).eq('user_id', users.assisted.id)
})
