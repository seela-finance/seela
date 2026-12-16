/** Bandeau de l'environnement de démo (lib/demo.ts) : en tête de toutes les pages, landing comprise. */
export default function DemoBanner() {
  return (
    <div
      role="note"
      className="w-full px-4 py-2 text-center text-[13px] leading-5"
      style={{ background: '#141517', color: '#F2F3F4', fontFamily: 'var(--font-inter), system-ui, sans-serif' }}
    >
      <span style={{ fontFamily: 'var(--font-jetbrains-mono), monospace', fontWeight: 600, letterSpacing: '0.08em', marginRight: 8 }}>
        DÉMONSTRATION
      </span>
      <span style={{ color: '#A7ABB3' }}>
        Sociétés et dossiers fictifs. Aucun dossier n’est présenté à un financeur, les emails arrivent dans la boîte démo.
      </span>
    </div>
  )
}
