// Les cinq formules en rangées à filets, pour les pages secteurs et métiers :
// remplace le grand tableau comparatif (gardé sur /solutions et les pages
// solution) pour alléger la page et éviter de répéter le même tableau partout.
import Link from 'next/link'
import { IconArrowRight } from '@/components/landing/icons'
import { COMPARISON_DIMENSIONS, getSolution } from '@/lib/seo/solutions'

const ONE_LINE: Record<string, string> = {
  'location-financiere': 'Un loyer fixe ; en fin de contrat, vous restituez, prolongez ou renouvelez.',
  'credit-bail': 'Un loyer, puis une option d’achat pour devenir propriétaire.',
  lld: 'La location avec services (entretien, remplacement) sur toute la durée.',
  loa: 'La location avec option d’achat, courante pour les véhicules.',
  leaseback: 'Vous cédez votre matériel au financeur et le louez : la trésorerie revient.',
}

export default function SolutionsStrip() {
  return (
    <div className="mk-solstrip">
      <ul className="mk-rows">
        {COMPARISON_DIMENSIONS.map((slug) => {
          const sol = getSolution(slug)
          if (!sol) return null
          return (
            <li key={slug}>
              <Link href={`/solutions/${slug}`} className="mk-rows__row">
                <span className="mk-rows__name">{sol.nav}</span>
                <span className="mk-rows__desc">{ONE_LINE[slug] ?? sol.tagline}</span>
                <IconArrowRight size={14} />
              </Link>
            </li>
          )
        })}
      </ul>
      <Link className="btn btn--secondary btn--sm" href="/solutions" style={{ marginTop: 20 }}>
        Comparer les cinq formules côte à côte <IconArrowRight size={14} />
      </Link>
    </div>
  )
}
