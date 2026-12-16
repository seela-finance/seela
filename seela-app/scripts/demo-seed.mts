// Comptes et données de démo (demo.everlease.fr), un jeu par personne, sur le Supabase de STAGING uniquement.
//
//   node --experimental-strip-types scripts/demo-seed.mts <louis|sumer|lorenzo>
//
// Le script remet le jeu de la personne à zéro (ses dossiers, ses pièces) puis le recrée : à relancer avant chaque démo.
// Les comptes gardent le mot de passe DEMO_PASSWORD (dans .env.staging.local, jamais affiché ni écrit ailleurs).
// Garde-fou : refuse de tourner si l'URL ou la clé ne désignent pas le projet de staging (e2e/support/staging.ts).
import { createHash, randomBytes } from 'node:crypto'
import { stagingAdmin } from '../e2e/support/staging.ts'
import { DEMO_PEOPLE, demoAccounts, type DemoAccount, type DemoPerson } from '../lib/demo-accounts.ts'

const person = process.argv[2] as DemoPerson
if (!(person in DEMO_PEOPLE)) {
  console.error(`Usage : node --experimental-strip-types scripts/demo-seed.mts <${Object.keys(DEMO_PEOPLE).join('|')}>`)
  process.exit(1)
}

const db = stagingAdmin()
const password = process.env.DEMO_PASSWORD ?? ''
if (password.length < 10) {
  console.error('DEMO_PASSWORD absent ou trop court (10 caractères minimum) : à poser dans .env.staging.local.')
  process.exit(1)
}

const accounts = demoAccounts(person)
const now = Date.now()
const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString()
const must = <T,>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (r.error || r.data == null) throw new Error(`${what} : ${r.error?.message ?? 'aucune donnée'}`)
  return r.data
}

/** Société du jeu, retrouvée par son SIREN fictif (pas de contrainte d'unicité exploitable en upsert). */
async function saveCompany(siren: string, fields: Record<string, unknown>, knownId?: string): Promise<string> {
  const id = knownId ?? (await db.from('companies').select('id').eq('siren', siren).maybeSingle()).data?.id
  const r = id
    ? await db.from('companies').update(fields).eq('id', id).select('id').single()
    : await db.from('companies').insert(fields).select('id').single()
  return (must(r, `Société ${siren}`) as { id: string }).id
}

/** Compte Supabase (créé ou remis au mot de passe de démo), sa société et son contact. */
async function ensureAccount(a: DemoAccount): Promise<{ userId: string; companyId: string | null; contactId: string }> {
  const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 })
  let user = list?.users.find(u => u.email === a.email)
  const res = user
    ? await db.auth.admin.updateUserById(user.id, { password, email_confirm: true })
    : await db.auth.admin.createUser({ email: a.email, password, email_confirm: true })
  if (res.error || !res.data.user) throw new Error(`Compte ${a.email} : ${res.error?.message}`)
  user = res.data.user


  let companyId: string | null = null
  if (a.company) {
    const existing = await db.from('companies').select('id').eq('siren', a.company.siren).maybeSingle()
    const fields = {
      name: a.company.name, siren: a.company.siren, creation_year: a.company.creationYear, naf_code: a.company.naf,
      address: a.company.address, sector: a.company.sector, onboarding_completed: true, kyc_completed: true,
      revenue_declared: a.company.revenue, result_declared: a.company.result, source: 'Démo',
      partner_enabled: a.role === 'distributeur', lifecycle_stage: a.role === 'distributeur' ? 'partenaire' : 'client',
    }
    companyId = await saveCompany(a.company.siren, fields, existing.data?.id)
  }
  const contact = must(await db.from('contacts').upsert(
    { user_id: user.id, email: a.email, first_name: a.firstName, last_name: a.lastName, job_title: a.jobTitle, company_id: companyId },
    { onConflict: 'user_id' },
  ).select('id').single(), `Contact ${a.email}`) as { id: string }
  return { userId: user.id, companyId, contactId: contact.id }
}

/** Efface les dossiers et pièces du jeu : ceux des sociétés démo, et ceux que le distributeur démo a apportés. */
async function wipe(companyIds: string[]) {
  const ids = companyIds.join(',')
  const { data: reqs } = await db.from('financing_requests').select('id').or(`company_id.in.(${ids}),partner_company_id.in.(${ids})`)
  const requestIds = (reqs ?? []).map(r => r.id as string)
  if (requestIds.length) {
    for (const t of ['credit_analyses', 'request_invitations', 'offers', 'line_items', 'company_documents']) {
      await db.from(t).delete().in('request_id', requestIds) // tables absentes ou sans ligne : sans effet
    }
    must(await db.from('financing_requests').delete().in('id', requestIds).select('id'), 'Suppression des dossiers')
  }
  await db.from('company_documents').delete().in('company_id', companyIds)
  return requestIds.length
}

type Line = { description: string; quantity: number; unit_price: number; family: string; type?: string }
type OfferSeed = { publicName: string; monthly: number; months: number; recommended?: boolean; selected?: boolean; status?: string }

async function createRequest(r: {
  userId: string | null; companyId: string; /** contacts.id */ createdBy: string; status: string; ageDays: number
  supplier: string; asset: string; lines: Line[]; months: number; notes?: string
  partnerCompanyId?: string; partnerContactId?: string; clientJoined?: boolean; contractStart?: string
  invitedEmail?: string; invitedName?: string; offers?: OfferSeed[]
  /** Dossier distributeur arrivé chez l'équipe, pas encore vérifié : client noté, rien ne lui est parti */
  preparing?: boolean
}) {
  const total = r.lines.reduce((s, l) => s + l.quantity * l.unit_price, 0)
  const req = must(await db.from('financing_requests').insert({
    user_id: r.userId, company_id: r.companyId, created_by: r.createdBy, status: r.status,
    document_type: 'devis', document_url: null, duration_months: r.months, periodicite: 'mensuelle', total_amount: total,
    supplier_name: r.supplier, document_number: `DEV-${randomBytes(2).toString('hex').toUpperCase()}`, document_date: daysAgo(r.ageDays + 3).slice(0, 10),
    asset_label: r.asset, notes: r.notes ?? null,
    partner_company_id: r.partnerCompanyId ?? null, partner_contact_id: r.partnerContactId ?? null,
    client_joined_at: r.clientJoined ? daysAgo(r.ageDays - 1) : null, contract_start_date: r.contractStart ?? null,
    invited_email: r.invitedEmail ?? null, invited_name: r.invitedName ?? null, invited_at: r.invitedEmail && !r.preparing ? daysAgo(r.ageDays) : null,
    assisted_at: r.preparing ? daysAgo(r.ageDays) : null, situations: r.preparing ? [] : null,
    created_at: daysAgo(r.ageDays), updated_at: daysAgo(Math.max(0, r.ageDays - 2)),
  }).select('id').single(), `Dossier ${r.asset}`) as { id: string }

  must(await db.from('line_items').insert(r.lines.map(l => ({
    request_id: req.id, description: l.description, quantity: l.quantity, unit_price: l.unit_price,
    total_price: l.quantity * l.unit_price, selected: true, equipment_family: l.family, equipment_type: l.type ?? null,
  }))).select('id'), `Lignes ${r.asset}`)

  for (const o of r.offers ?? []) {
    must(await db.from('offers').insert({
      request_id: req.id, leaser_name: `Démo · ${o.publicName}`, public_name: o.publicName, monthly_payment: o.monthly,
      duration_months: o.months, status: o.status ?? 'indicative', selected: o.selected ?? false, periodicite: 'mensuelle',
      recommended: o.recommended ?? false, source: 'manual', created_at: daysAgo(Math.max(0, r.ageDays - 1)),
    }).select('id'), `Offre ${r.asset}`)
  }
  if (r.invitedEmail && !r.preparing) {
    must(await db.from('request_invitations').insert({
      request_id: req.id, email: r.invitedEmail, created_by: r.createdBy,
      token_hash: createHash('sha256').update(randomBytes(32)).digest('hex'), // lien perdu : « Renvoyer l'invitation » en crée un neuf
      expires_at: new Date(now + 25 * 86_400_000).toISOString(), created_at: daysAgo(r.ageDays),
    }).select('id'), `Invitation ${r.asset}`)
  }
  return req.id
}

// ── Jeu de démo ──────────────────────────────────────────────────────────────

const ids = {} as Record<DemoAccount['role'], { userId: string; companyId: string | null; contactId: string }>
for (const a of Object.values(accounts)) ids[a.role] = await ensureAccount(a)

const admin = accounts.admin
must(await db.from('admins').upsert({ user_id: ids.admin.userId, name: admin.adminName, role: admin.adminRole }, { onConflict: 'user_id' }).select('user_id'), 'Accès admin')

// Société du client que le distributeur « apporte » sans compte (dossier en cours d'analyse chez l'équipe)
const prospect = accounts.distributeur.prospect!
const prospectCompany = { id: await saveCompany(prospect.siren, {
  name: prospect.name, siren: prospect.siren, creation_year: prospect.creationYear, naf_code: prospect.naf,
  address: prospect.address, sector: prospect.sector, source: 'Démo', lifecycle_stage: 'prospect',
}) }

const companyIds = [ids.distributeur.companyId!, ids.client.companyId!, ids.invite.companyId!, prospectCompany.id]
const wiped = await wipe(companyIds)

const partner = { partnerCompanyId: ids.distributeur.companyId!, partnerContactId: ids.distributeur.contactId }

// Client direct : un dossier avec offres, un contrat actif, un brouillon
await createRequest({
  userId: ids.client.userId, companyId: ids.client.companyId!, createdBy: ids.client.contactId, status: 'offers_available', ageDays: 4,
  supplier: 'Fournil Équipement (démo)', asset: 'Four à sole et pétrin', months: 48,
  lines: [
    { description: 'Four à sole électrique 4 étages, 8 m²', quantity: 1, unit_price: 38_500, family: 'chr', type: 'boulangerie-patisserie' },
    { description: 'Pétrin à spirale 80 kg', quantity: 1, unit_price: 9_800, family: 'chr', type: 'boulangerie-patisserie' },
    { description: 'Installation et mise en service', quantity: 1, unit_price: 2_400, family: 'chr', type: 'boulangerie-patisserie' },
  ],
  offers: [
    { publicName: 'Financeur A · Banque', monthly: 1_148, months: 48, recommended: true },
    { publicName: 'Financeur B · Loueur spécialisé', monthly: 1_196, months: 48 },
  ],
})
await createRequest({
  userId: ids.client.userId, companyId: ids.client.companyId!, createdBy: ids.client.contactId, status: 'active', ageDays: 120,
  supplier: 'Froid Pro Services (démo)', asset: 'Vitrine réfrigérée', months: 36, contractStart: daysAgo(90).slice(0, 10),
  lines: [{ description: 'Vitrine réfrigérée pâtisserie 2 m', quantity: 1, unit_price: 11_900, family: 'mobilier', type: 'vitrines-eclairage' }],
  offers: [{ publicName: 'Financeur A · Banque', monthly: 382, months: 36, selected: true, status: 'confirmed' }],
})
await createRequest({
  userId: ids.client.userId, companyId: ids.client.companyId!, createdBy: ids.client.contactId, status: 'draft', ageDays: 1,
  supplier: 'Bureau Direct (démo)', asset: 'Caisse et terminal de paiement', months: 36,
  lines: [{ description: 'Caisse enregistreuse tactile et imprimante', quantity: 1, unit_price: 2_350, family: 'informatique', type: 'encaissement' }],
})

// Distributeur : un dossier rejoint par son client (offres), un dossier arrivé chez l'équipe, à vérifier puis à inviter
await createRequest({
  userId: ids.client.userId, companyId: ids.client.companyId!, createdBy: ids.distributeur.contactId, status: 'offers_available', ageDays: 9,
  supplier: accounts.distributeur.company!.name, asset: 'Laminoir et chambre de pousse', months: 60, clientJoined: true, ...partner,
  lines: [
    { description: 'Laminoir à pâte 600 mm', quantity: 1, unit_price: 7_900, family: 'chr', type: 'boulangerie-patisserie' },
    { description: 'Chambre de pousse contrôlée 2 chariots', quantity: 1, unit_price: 14_600, family: 'chr', type: 'boulangerie-patisserie' },
  ],
  offers: [{ publicName: 'Financeur C · Loueur indépendant', monthly: 468, months: 60, recommended: true }],
})
await createRequest({
  userId: null, companyId: prospectCompany.id, createdBy: ids.distributeur.contactId, status: 'draft', ageDays: 2,
  supplier: accounts.distributeur.company!.name, asset: 'Cuisine centrale', months: 48, ...partner,
  invitedEmail: prospect.email, invitedName: prospect.contactName, preparing: true,
  lines: [
    { description: 'Fourneau 6 feux et four mixte 10 niveaux', quantity: 1, unit_price: 21_400, family: 'chr', type: 'cuisine-pro' },
    { description: 'Cellule de refroidissement rapide', quantity: 1, unit_price: 8_700, family: 'chr', type: 'froid-conservation' },
    { description: 'Lave-vaisselle à capot', quantity: 1, unit_price: 5_200, family: 'chr', type: 'cuisine-pro' },
  ],
})

console.log(`Jeu de démo « ${person} » prêt (${wiped} dossier(s) effacé(s), 5 recréés). Comptes :`)
for (const a of Object.values(accounts)) console.log(`  ${a.label.padEnd(26)} ${a.email}`)
console.log(`  Société à inviter en direct : ${accounts.invite.company!.name}, SIREN ${accounts.invite.company!.siren}, email ${accounts.invite.email}`)
console.log('Mot de passe : DEMO_PASSWORD (non affiché).')
