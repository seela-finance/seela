// Ouverture d'une fiche dossier : le squelette s'affiche tout de suite (droits déjà vérifiés par le layout admin)
export default function AdminLoading() {
  return (
    <div className="px-6 py-6 max-w-6xl space-y-4" role="status" aria-label="Chargement">
      <span className="ev-skeleton" style={{ height: 14, width: 160 }} />
      <span className="ev-skeleton" style={{ height: 28, width: 320 }} />
      <div className="ev-card p-4 space-y-3">
        <span className="ev-skeleton" style={{ height: 12, width: 120 }} />
        <span className="ev-skeleton" style={{ height: 16, width: '70%' }} />
        <span className="ev-skeleton" style={{ height: 16, width: '55%' }} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="ev-card p-4 space-y-3"><span className="ev-skeleton" style={{ height: 12, width: 140 }} /><span className="ev-skeleton" style={{ height: 120 }} /></div>
        <div className="ev-card p-4 space-y-3"><span className="ev-skeleton" style={{ height: 12, width: 140 }} /><span className="ev-skeleton" style={{ height: 120 }} /></div>
      </div>
    </div>
  )
}
