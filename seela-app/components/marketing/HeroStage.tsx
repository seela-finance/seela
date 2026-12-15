// Visuel des en-têtes des pages de contenu (secteurs, métiers, solutions,
// pages money) : une scène en dégradé « Aurore » qui porte une carte produit,
// le loyer d'un exemple illustratif tel que le simulateur le calcule. Les
// barres rappellent la signature de la home (un loyer par mois). Quand le
// secteur a une photo, elle occupe la scène en noir et blanc et la carte se
// pose dessus.
import Link from 'next/link'
import { IconArrowRight } from '@/components/landing/icons'
import { SIMULATOR_PATH } from '@/lib/simulateur'
import { exampleFigures } from '@/lib/seo/examples'
import type { SectorExample } from '@/lib/seo/sectors'

export default function HeroStage({
  example,
  photo,
}: {
  example: SectorExample
  /** Photo du secteur (chemin public) et son texte alternatif. */
  photo?: { src: string; alt: string } | null
}) {
  const fig = exampleFigures(example)
  if (!fig) return null
  return (
    <div className={`stage ${photo ? 'mk-hstage mk-hstage--photo' : 'stage--hero mk-hstage'}`}>
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="mk-hstage__img mk-img" src={photo.src} alt={photo.alt} loading="eager" />
      )}
      <div className="float mk-hcard">
        <div className="mk-hcard__top">
          <span className="mk-hcard__kicker">Exemple illustratif</span>
          <span className="mk-hcard__tag">{fig.months} mois</span>
        </div>
        <div className="mk-hcard__label">{example.label}</div>
        <dl className="mk-hcard__rows">
          <div><dt>Montant financé</dt><dd className="mono">{fig.amountLabel}&nbsp;€ HT</dd></div>
          <div className="mk-hcard__rent"><dt>Loyer mensuel</dt><dd><span className="mono">{fig.monthlyLabel}&nbsp;€</span> HT</dd></div>
        </dl>
        <div className="mk-hcard__bars" aria-hidden="true">
          {Array.from({ length: fig.months }, (_, i) => <i key={i} />)}
        </div>
        <Link className="mk-hcard__cta" href={SIMULATOR_PATH}>
          Simuler mon équipement <IconArrowRight size={14} />
        </Link>
        <p className="mk-hcard__legal">Hors assurance et services. Sous réserve d&apos;acceptation du dossier par le financeur.</p>
      </div>
    </div>
  )
}

/** Variante des pages solution : la fiche « En bref » de la formule, posée
 *  sur la scène comme une fiche produit. */
export function HeroFactsStage({ title, facts }: { title: string; facts: { label: string; value: string }[] }) {
  return (
    <div className="stage stage--hero mk-hstage">
      <aside className="float mk-hcard" aria-label="Repères clés">
        <div className="mk-hcard__top">
          <span className="mk-hcard__kicker">En bref</span>
        </div>
        <div className="mk-hcard__label">{title}</div>
        <dl className="mk-hcard__rows mk-hcard__rows--facts">
          {facts.map((f) => (
            <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>
          ))}
        </dl>
        <Link className="mk-hcard__cta" href={SIMULATOR_PATH}>
          Simuler mon loyer <IconArrowRight size={14} />
        </Link>
      </aside>
    </div>
  )
}
