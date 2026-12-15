import Link from 'next/link'
import { requireCapability } from '@/lib/admin'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { Breadcrumb } from '@/components/admin/ui'
import { isHubspotConfigured, loadDealPrefill, loadOpenDeals, type OpenDeal } from '@/lib/hubspot-sync'
import { dealUrl, parseDealId, stageKey, STAGE_LABEL, type DealPrefill } from '@/lib/hubspot-deals'
import NewDossierForm from './NewDossierForm'

const eur = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`
const stageLabel = (id: string | null) => { const k = stageKey(id); return k ? STAGE_LABEL[k] : 'Étape inconnue' }

// Lot 4 « Dossier assisté » : après l'appel, l'équipe crée le dossier et invite le client (docs/dossier-assiste.md).
// HubSpot ↔ admin (docs/hubspot.md) : le formulaire se pré-remplit depuis une affaire du pipeline « Clients finaux ».
export default async function NewDossierPage({ searchParams }: { searchParams: Promise<{ deal?: string }> }) {
  const admin = await requireCapability('decide_requests')
  if (!isServiceRoleConfigured()) return <p className="ev-alert ev-alert--danger m-6">{SERVICE_ROLE_MISSING_MESSAGE}</p>
  const db = createAdminClient()
  const { data } = await db.from('admins').select('user_id, name').order('created_at')
  const team = ((data ?? []) as { user_id: string; name: string }[]).map(t => ({ id: t.user_id, name: t.name }))

  const dealId = parseDealId((await searchParams).deal)
  let prefill: DealPrefill | null = null
  let deals: OpenDeal[] | null = null
  let hubspotError: string | null = null
  if (isHubspotConfigured()) {
    try {
      if (dealId) {
        prefill = await loadDealPrefill(dealId)
        if (!prefill) hubspotError = 'Affaire introuvable dans HubSpot.'
      } else {
        deals = await loadOpenDeals(db)
      }
    } catch (err) {
      console.error('[hubspot] nouveau dossier', err)
      hubspotError = 'HubSpot ne répond pas : remplissez le formulaire à la main.'
    }
  }

  return (
    <div>
      <Breadcrumb items={[{ label: 'Dossiers', href: '/admin' }, { label: 'Nouveau dossier' }]} />
      <div className="px-4 sm:px-6 py-6 max-w-3xl">
        <h1 className="ev-display" style={{ fontSize: 26, color: 'var(--ink)' }}>Nouveau dossier</h1>
        <p className="text-sm mt-1 mb-5" style={{ color: 'var(--ink-3)' }}>
          Déposez le devis reçu : Claude le lit et remplit le formulaire, vous vérifiez. Rien ne part au client tant que vous ne cliquez pas sur « Créer et inviter le client ».
        </p>

        {hubspotError && <p className="ev-alert ev-alert--warning mb-4">{hubspotError}</p>}

        {prefill && (
          <div className="ev-card px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-3" data-testid="affaire-importee">
            <div className="min-w-0">
              <p className="ev-kicker">Depuis HubSpot</p>
              <p className="text-sm font-medium mt-1" style={{ color: 'var(--ink)' }}>{prefill.dealName}</p>
              <p className="text-xs" style={{ color: 'var(--ink-3)' }}>
                {stageLabel(prefill.stage)} · vérifiez les champs : ce qui manquait dans HubSpot reste vide.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={dealUrl(prefill.dealId)} target="_blank" rel="noopener noreferrer" className="ev-btn ev-btn--ghost ev-btn--sm">Ouvrir l’affaire</a>
              <Link href="/admin/dossiers/nouveau" className="ev-btn ev-btn--ghost ev-btn--sm">Formulaire vide</Link>
            </div>
          </div>
        )}

        {deals && deals.length > 0 && (
          <section className="ev-card mb-4" data-testid="affaires-hubspot">
            <div className="px-4 py-3 flex items-center justify-between gap-3 border-b" style={{ borderColor: 'var(--line)' }}>
              <h2 className="ev-kicker">Affaires HubSpot sans dossier</h2>
              <span className="ev-mono text-xs" style={{ color: 'var(--ink-3)' }}>{deals.length}</span>
            </div>
            <ul className="divide-y divide-[var(--line)]">
              {deals.map(d => (
                <li key={d.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--ink)' }}>{d.name}</p>
                    <p className="text-xs" style={{ color: 'var(--ink-3)' }}>{stageLabel(d.stage)}{d.amount ? ` · ${eur(d.amount)} HT` : ''}</p>
                  </div>
                  <Link href={`/admin/dossiers/nouveau?deal=${d.id}`} className="ev-btn ev-btn--ghost ev-btn--sm">Créer le dossier</Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <NewDossierForm key={prefill?.dealId ?? 'vide'} team={team} me={admin.userId} prefill={prefill} />
      </div>
    </div>
  )
}
