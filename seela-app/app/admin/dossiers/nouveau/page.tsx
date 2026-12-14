import { requireCapability } from '@/lib/admin'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import { Breadcrumb } from '@/components/admin/ui'
import NewDossierForm from './NewDossierForm'

// Lot 4 « Dossier assisté » : après l'appel, l'équipe crée le dossier et invite le client (docs/dossier-assiste.md).
export default async function NewDossierPage() {
  const admin = await requireCapability('decide_requests')
  if (!isServiceRoleConfigured()) return <p className="ev-alert ev-alert--danger m-6">{SERVICE_ROLE_MISSING_MESSAGE}</p>
  const { data } = await createAdminClient().from('admins').select('user_id, name').order('created_at')
  const team = ((data ?? []) as { user_id: string; name: string }[]).map(t => ({ id: t.user_id, name: t.name }))

  return (
    <div>
      <Breadcrumb items={[{ label: 'Dossiers', href: '/admin' }, { label: 'Nouveau dossier' }]} />
      <div className="px-4 sm:px-6 py-6 max-w-3xl">
        <h1 className="ev-display" style={{ fontSize: 26, color: 'var(--ink)' }}>Nouveau dossier</h1>
        <p className="text-sm mt-1 mb-5" style={{ color: 'var(--ink-3)' }}>
          Après l’appel : la société, le besoin, le devis reçu. Rien ne part au client tant que vous ne cliquez pas sur « Créer et inviter le client ».
        </p>
        <NewDossierForm team={team} me={admin.userId} />
      </div>
    </div>
  )
}
