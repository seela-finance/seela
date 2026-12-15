// Tuiles du hub /secteurs, sur le modèle de la home : photo en noir et blanc
// quand le secteur en a une, sinon une scène en dégradé qui porte le loyer
// de l'exemple du secteur (calculé comme dans le simulateur).
import Image from 'next/image'
import Link from 'next/link'
import type { Sector } from '@/lib/seo/sectors'
import { hasSectorPhoto } from '@/lib/seo/sector-photos'
import { exampleFigures } from '@/lib/seo/examples'

export default function SectorTiles({ sectors }: { sectors: Sector[] }) {
  return (
    <div className="hm-sectors mk-sectiles">
      {sectors.map((s) => {
        const fig = s.examples[0] ? exampleFigures(s.examples[0]) : null
        return (
          <Link className="hm-sector" href={`/secteurs/${s.slug}`} key={s.slug}>
            {hasSectorPhoto(s.slug) ? (
              <span className="hm-sector__img">
                <Image src={`/secteurs/${s.slug}-hero.jpg`} alt={s.photos.hero.alt} fill sizes="(max-width: 600px) 100vw, (max-width: 1080px) 50vw, 300px" style={{ objectFit: 'cover' }} />
              </span>
            ) : (
              <span className="hm-sector__img stage--hero mk-sectile__stage">
                {fig && (
                  <span className="float mk-sectile__card">
                    <span className="mk-hcard__kicker">Exemple illustratif</span>
                    <span className="mk-sectile__label">{s.examples[0].label}</span>
                    <span className="mk-sectile__rent"><span className="mono">{fig.monthlyLabel}&nbsp;€</span> HT / mois</span>
                    <span className="mk-sectile__dur">sur {fig.months} mois, hors assurance et services</span>
                  </span>
                )}
              </span>
            )}
            <span className="hm-sector__cap">
              <h2 className="hm-sector__n">{s.name}</h2>
              <span className="hm-sector__go">Voir →</span>
            </span>
          </Link>
        )
      })}
    </div>
  )
}
