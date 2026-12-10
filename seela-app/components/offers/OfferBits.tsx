// Petits éléments communs aux pages d'offres (liste, comparatif, fiche). Composants serveur.
import { financeurKind } from '@/lib/offers'

export function eur(n: number | string | null | undefined) {
  if (n == null || n === '') return '—'
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n))
}

const KIND_ICONS: Record<string, React.ReactNode> = {
  Banque: <path d="M2.5 6.5L8 3l5.5 3.5M3.5 6.5v5M6.5 6.5v5M9.5 6.5v5M12.5 6.5v5M2.5 13h11" />,
  'Loueur spécialisé': <><path d="M9.5 3a2.5 2.5 0 00.5 3l-4 4a2.5 2.5 0 00-3 .5l2 2a2.5 2.5 0 00.5-3l4-4a2.5 2.5 0 003-.5l-2-2z" /><path d="M11 8l2.5 2.5" /></>,
  'Loueur indépendant': <path d="M2.5 6L3.5 3h9l1 3M2.5 6v6.5a.5.5 0 00.5.5h10a.5.5 0 00.5-.5V6M2.5 6h11M5.5 9.5h2" />,
}

/** Type de financeur avec son pictogramme ; jamais son nom. */
export function FinanceurType({ publicName, className = '' }: { publicName: string | null | undefined; className?: string }) {
  const kind = financeurKind(publicName)
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} style={{ color: 'var(--ink-2)' }}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {KIND_ICONS[kind] ?? KIND_ICONS.Banque}
      </svg>
      {kind}
    </span>
  )
}

/** Étiquettes d'une offre : réponse instantanée (fait propre à l'offre) puis l'étiquette comparative éventuelle. */
export function OfferTags({ instant, label }: { instant?: boolean | null; label?: string | null }) {
  if (!instant && !label) return null
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {instant && <span className="ev-tag ev-tag--accent"><span className="ev-tag__dot" />Réponse instantanée</span>}
      {label && <span className={label === 'Loyer le plus bas' ? 'ev-tag ev-tag--ok' : 'ev-tag'}>{label}</span>}
    </span>
  )
}

/** Petite jauge de la marque (arc cobalt, aiguille encre), devant « Notre recommandation ». */
export function MiniGauge({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.59} viewBox="0 0 200 118" aria-hidden="true">
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="#DCDEE1" strokeWidth="16" strokeLinecap="round" />
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="#1F3BFF" strokeWidth="16" strokeLinecap="round" style={{ strokeDasharray: 251.4, strokeDashoffset: 38 }} />
      <g style={{ transformOrigin: '100px 100px', transform: 'rotate(63deg)' }}>
        <line x1="100" y1="100" x2="100" y2="40" stroke="#141517" strokeWidth="10" strokeLinecap="round" />
        <circle cx="100" cy="100" r="12" fill="#141517" />
      </g>
    </svg>
  )
}

export const OFFER_DISCLAIMER = 'Montants indicatifs, hors assurance et services. Sous réserve d’acceptation du dossier par le financeur.'
