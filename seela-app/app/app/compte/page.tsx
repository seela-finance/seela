import Link from 'next/link'
import { redirect } from 'next/navigation'
import TopActions from '@/components/TopActions'
import PieceRow from '@/components/PieceRow'
import ProfileHero from '@/components/ProfileHero'
import ActivityCard from '@/components/ActivityCard'
import ContactForm from './ContactForm'
import { saveActivityAction } from './actions'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'
import { loadAccount } from '@/lib/account'
import { loadCompanyPieces } from '@/lib/pieces-store'
import { pieceChecklist, SENSITIVE_RETENTION_DAYS, type ChecklistRow, type PieceGroup } from '@/lib/pieces'
import { profileState, type CompanyActivity, type ProfileReview } from '@/lib/profile'
import { fetchRegistry } from '@/lib/company-registry'
import { RS } from '@/lib/status'

// Le dépôt d'une pièce attend sa lecture par Claude (quelques secondes)
export const maxDuration = 60

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ev-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <h2 className="ev-kicker">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

type ProfileRow = CompanyActivity & ProfileReview & { partner_enabled: boolean | null; address: string | null }

// « Mon profil » (cadrage plateforme, lot 3) : la fiche de la société, remplie une fois et valable pour tous ses
// dossiers. Jauge et étapes en haut, « À faire », puis les blocs : identité, pièces, comptes, banque, activité.
export default async function ComptePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')

  const account = await loadAccount(supabase, user.id)
  const company = account?.company ?? null
  const db = isServiceRoleConfigured() ? createAdminClient() : null
  const { data: contactRow } = await supabase.from('contacts').select('job_title').eq('user_id', user.id).maybeSingle()
  const jobTitle = (contactRow as { job_title?: string | null } | null)?.job_title ?? ''

  let profile: ProfileRow | null = null
  let rows: ChecklistRow[] = []
  let contractRows: ChecklistRow[] = []
  let registry: Awaited<ReturnType<typeof fetchRegistry>> | null = null
  if (company && db) {
    const [{ data: row, error }, docs, { data: requests }, reg] = await Promise.all([
      db.from('companies').select('partner_enabled, address, description, headcount, main_clients, seasonality, profile_reviewed_at, profile_criteria').eq('id', company.id).maybeSingle(),
      loadCompanyPieces(db, company.id),
      db.from('financing_requests').select('status').eq('company_id', company.id),
      fetchRegistry(company.siren),
    ])
    // Avant la migration du lot 3 : les colonnes de l'activité manquent, on lit le reste
    const fallback = error ? (await db.from('companies').select('partner_enabled, address, description, headcount').eq('id', company.id).maybeSingle()).data : null
    profile = { main_clients: null, seasonality: null, profile_reviewed_at: null, profile_criteria: null, ...((row ?? fallback) as Partial<ProfileRow> | null) } as ProfileRow
    registry = reg
    const statuses = (requests ?? []).map(r => r.status as string)
    // Pièce d'identité et RIB : demandés seulement une fois le financeur d'accord
    const contractPhase = statuses.some(s => s === RS.leaser_confirmed || s === RS.active)
    rows = pieceChecklist(company, docs, 'dossier')
    contractRows = contractPhase ? pieceChecklist(company, docs, 'contrat') : []
  }
  const partner = !!profile?.partner_enabled
  const state = profileState(rows, profile)
  const reg = registry?.status === 'ok' ? registry.company : null
  const director = reg?.directors.find(d => d.kind === 'person') ?? reg?.directors[0] ?? null
  const identity: [string, string | null, boolean?][] = company ? [
    ['Raison sociale', company.name],
    ['SIREN', company.siren, true],
    ['Forme · NAF', [company.legal_form, company.naf_code ?? reg?.nafCode].filter(Boolean).join(' · ') || null],
    ['Adresse', profile?.address ?? reg?.address ?? null],
    ['Création', company.creation_year ? String(company.creation_year) : null],
    ['Dirigeant', director ? [director.name, director.role?.toLowerCase()].filter(Boolean).join(', ') : null],
  ] : []

  const identityCard = company && (
    <Card title="Identité" right={<span className="text-xs" style={{ color: 'var(--ink-3)' }}>Registre des entreprises</span>}>
      <dl className="divide-y divide-[var(--line)]">
        {identity.map(([k, v, mono]) => (
          <div key={k} className="grid grid-cols-[120px_1fr] gap-4 px-4 sm:px-5 py-2.5 text-sm">
            <dt style={{ color: 'var(--ink-3)' }}>{k}</dt>
            <dd className={mono ? 'ev-mono' : ''} style={{ color: v ? 'var(--ink)' : 'var(--ink-3)' }}>{v ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="px-4 sm:px-5 py-2.5 text-xs" style={{ color: 'var(--ink-3)', borderTop: '1px solid var(--line)' }}>
        Une erreur ? Écrivez-nous à contact@everlease.fr.
      </p>
    </Card>
  )

  const groupCard = (group: PieceGroup, title: string) => {
    // Une pièce en plus n'apparaît dans son bloc qu'une fois déposée (avant, elle est dans « Pour renforcer »)
    const list = rows.filter(r => r.group === group && (r.tier === 'requis' || r.status !== 'a_deposer'))
    if (list.length === 0) return null
    // Le compteur ne porte que sur les pièces nécessaires : une pièce en plus ne fait pas « 0 / 1 »
    const required = list.filter(r => r.tier === 'requis')
    const done = required.filter(r => r.status === 'validee' || r.status === 'dispensee').length
    return (
      <Card key={group} title={title} right={required.length > 0 ? <span className="ev-mono text-xs" style={{ color: 'var(--ink-3)' }}>{done} / {required.length}</span> : undefined}>
        <ul className="divide-y divide-[var(--line)]">
          {list.map(row => <PieceRow key={row.key} row={row} companyId={company!.id} mode="status" />)}
        </ul>
      </Card>
    )
  }

  return (
    <div>
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <span className="text-sm font-medium" style={{ color: 'var(--ink)' }}>Mon profil</span>
        <TopActions />
      </div>

      <div className="px-4 sm:px-8 py-6 sm:py-8 max-w-6xl space-y-4">
        <div className="mb-2">
          <h1 className="ev-display" style={{ fontSize: 28, color: 'var(--ink)' }}>Mon profil</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--ink-3)' }}>La fiche de votre société. Elle sert à tous vos dossiers de financement.</p>
        </div>

        {!company && (
          <Card title="Société">
            <div className="px-4 sm:px-5 py-6 text-sm" style={{ color: 'var(--ink-3)' }}>
              Votre société n’est pas encore renseignée. <Link href="/app/onboarding" className="underline" style={{ color: 'var(--ink)' }}>Compléter mon inscription</Link>
            </div>
          </Card>
        )}

        {company && partner && identityCard}

        {company && !partner && (
          <>
            <ProfileHero state={state} />
            <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] items-start">
              <div className="grid gap-4 min-w-0">
                {state.toDo.length > 0 && (
                  <Card title="À faire" right={<span className="ev-tag ev-tag--warning"><span className="ev-tag__dot" />À compléter</span>}>
                    <ul className="divide-y divide-[var(--line)]">
                      {state.toDo.map(row => <PieceRow key={row.key} row={row} companyId={company.id} mode="todo" />)}
                    </ul>
                  </Card>
                )}
                {state.bonus.length > 0 && (
                  <Card title="Pour renforcer votre dossier" right={<span className="text-xs" style={{ color: 'var(--ink-3)' }}>Facultatif</span>}>
                    <p className="px-4 sm:px-5 pt-3 text-xs" style={{ color: 'var(--ink-3)', lineHeight: 1.6 }}>
                      Pas obligatoires, mais elles aident le financeur à dire oui, surtout pour un montant important.
                    </p>
                    <ul className="divide-y divide-[var(--line)]">
                      {state.bonus.map(row => <PieceRow key={row.key} row={row} companyId={company.id} mode="bonus" />)}
                    </ul>
                  </Card>
                )}
                {groupCard('societe', 'Pièces société')}
                {groupCard('comptes', 'Comptes')}
                {contractRows.length > 0 && (
                  <Card title="Mise en place du contrat">
                    <p className="px-4 sm:px-5 pt-3 text-xs" style={{ color: 'var(--ink-3)', lineHeight: 1.6 }}>
                      Le financeur a accepté votre dossier. Ces deux pièces servent à établir le contrat et sont effacées de nos serveurs {SENSITIVE_RETENTION_DAYS} jours après sa mise en place.
                    </p>
                    <ul className="divide-y divide-[var(--line)]">
                      {contractRows.map(row => <PieceRow key={row.key} row={row} companyId={company.id} />)}
                    </ul>
                  </Card>
                )}
              </div>
              <div className="grid gap-4 min-w-0">
                {identityCard}
                <ActivityCard
                  activity={{ description: profile?.description ?? null, headcount: profile?.headcount ?? null, main_clients: profile?.main_clients ?? null, seasonality: profile?.seasonality ?? null }}
                  action={saveActivityAction}
                  footnote="Renseignée par notre équipe après votre appel. Vous pouvez la corriger."
                />
                {groupCard('banque', 'Banque')}
              </div>
            </div>
          </>
        )}

        <Card title="Vos coordonnées">
          <ContactForm
            email={user.email ?? ''}
            initial={{ first_name: account?.firstName ?? '', last_name: account?.lastName ?? '', phone: account?.phone ?? '', role: jobTitle }}
          />
        </Card>
      </div>
    </div>
  )
}
