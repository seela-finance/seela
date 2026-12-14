// Renders a full sector page from a Sector data object. The hero pairs text
// with a photo slot; the solution × secteur mapping is the centrepiece and
// links contextually to each /solutions/[slug] page.
//
// Layout: every section uses the full-width `.lp-wrap` (one shared left
// gutter); prose-only blocks (intro, FAQ) are width-capped with `.mk-measure`
// but stay LEFT-aligned so all blocks line up on the same left edge.
import Link from 'next/link'
import { SparkleGlyph, IconArrowRight, IconCheckSm } from '@/components/landing/icons'
import { getSolution } from '@/lib/seo/solutions'
import { getSector, type Sector } from '@/lib/seo/sectors'
import { getMetiersForSector } from '@/lib/seo/metiers'
import Breadcrumbs from './Breadcrumbs'
import ComparisonTable from './ComparisonTable'
import ImageSlot from './ImageSlot'
import CallbackSection from './CallbackSection'
import { hasSectorPhoto } from '@/lib/seo/sector-photos'

export default function SectorView({ sector }: { sector: Sector }) {
  const related = sector.related.map(getSector).filter(Boolean) as Sector[]
  const metiers = getMetiersForSector(sector.slug)
  const photo = (kind: 'hero' | 'equipement' | 'ambiance') => hasSectorPhoto(sector.slug) ? `/secteurs/${sector.slug}-${kind}.jpg` : null
  const heroSrc = photo('hero')
  const equipSrc = photo('equipement')
  const ambianceSrc = photo('ambiance')

  return (
    <main>
      {/* Hero with photo */}
      <header className="lp-section" style={{ paddingBottom: 48 }}>
        <div className={`lp-wrap mk-hero${heroSrc ? '' : ' mk-hero--solo'}`}>
          <div className="mk-hero__text">
            <Breadcrumbs items={[
              { name: 'Accueil', path: '/' },
              { name: 'Secteurs', path: '/secteurs' },
              { name: sector.name },
            ]} />
            <span className="lp-eyebrow" style={{ marginTop: 18 }}><SparkleGlyph size={12} /> Secteur d&apos;activité</span>
            <h1 className="lp-h1" style={{ fontSize: 40, marginTop: 18 }}>{sector.h1}</h1>
            <p className="lp-lede" style={{ fontSize: 18, marginTop: 18 }}>{sector.tagline}</p>
            <div className="lp-cta-row" style={{ marginTop: 28, justifyContent: 'flex-start' }}>
              <Link className="btn btn--accent btn--lg" href="/simulateur-location-financiere">Estimer mon financement <IconArrowRight /></Link>
              <a className="btn btn--secondary btn--lg" href="#rappel">Parler à un expert</a>
            </div>
          </div>
          {heroSrc && (
            <div className="mk-hero__media">
              <ImageSlot photo={sector.photos.hero} src={heroSrc} ratio="4 / 3" />
            </div>
          )}
        </div>
      </header>

      {/* Intro (answer-first) — full width of the container */}
      <section className="lp-section" style={{ paddingTop: 0 }}>
        <div className="lp-wrap">
          <p className="lp-lede" style={{ fontSize: 17 }}>{sector.intro}</p>
        </div>
      </section>

      {/* Equipment financed */}
      <section className="lp-section" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
        <div className="lp-wrap">
          <h2 className="lp-h2" style={{ fontSize: 26 }}>Quels équipements financer ?</h2>
          <div className="mk-eqgrid2">
            {sector.equipment.map((e) => (
              <div key={e.category} className="card mk-eqcard">
                <div className="mk-eqcard__cat">{e.category}</div>
                <div className="mk-eqcard__ex">{e.examples}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why finance + contextual photo */}
      <section className="lp-section">
        <div className={`lp-wrap${equipSrc ? ' mk-split-media' : ''}`}>
          <div className="mk-split-media__text">
            <h2 className="lp-h2" style={{ fontSize: 26 }}>Pourquoi financer plutôt qu&apos;acheter ?</h2>
            <p className="lp-lede" style={{ fontSize: 16, marginTop: 16 }}>{sector.whyFinance}</p>
          </div>
          {equipSrc && (
            <div className="mk-split-media__img">
              <ImageSlot photo={sector.photos.equipment} src={equipSrc} ratio="4 / 3" />
            </div>
          )}
        </div>
      </section>

      {/* Solution × secteur mapping — the centrepiece */}
      <section className="lp-section" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
        <div className="lp-wrap">
          <h2 className="lp-h2" style={{ fontSize: 26 }}>Quel financement pour quel équipement ?</h2>
          <p className="lp-lede" style={{ fontSize: 15, marginTop: 12, marginBottom: 28, maxWidth: 640 }}>
            Chaque type d&apos;équipement a son financement idéal. Voici les associations recommandées pour votre secteur.
          </p>
          <div className="mk-fit">
            {sector.solutionFit.map((f, i) => {
              const sol = getSolution(f.solutionSlug)
              if (!sol) return null
              return (
                <div key={i} className="card mk-fit__card">
                  <div className="mk-fit__equip">{f.equipment}</div>
                  <div className="mk-fit__arrow">recommandé&nbsp;:</div>
                  <Link href={`/solutions/${sol.slug}`} className="mk-fit__sol">
                    {sol.name} <IconArrowRight size={13} />
                  </Link>
                  <p className="mk-fit__why">{f.why}</p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Indicative examples */}
      <section className="lp-section">
        <div className="lp-wrap">
          <div className="mk-section-head">
            <h2 className="lp-h2" style={{ fontSize: 26 }}>Exemples de financement</h2>
            <span className="badge badge--accent">Exemple illustratif</span>
          </div>
          <div className="mk-examples">
            {sector.examples.map((ex, i) => (
              <div key={i} className="card mk-example">
                <div className="mk-example__label">{ex.label}</div>
                <div className="mk-example__total"><span className="mono">{ex.total}</span> financés</div>
                <div className="mk-example__monthly">{ex.monthly}<span> / mois</span></div>
                <div className="mk-example__dur">sur {ex.duration}</div>
              </div>
            ))}
          </div>
          <p className="mk-legal" style={{ marginTop: 16 }}>
            Exemples illustratifs. Montants HT, hors assurance et services. Sous réserve d&apos;acceptation du dossier par le financeur.
          </p>
          <Link className="btn btn--secondary" href="/simulateur-location-financiere" style={{ marginTop: 20 }}>
            Simuler le loyer de mon équipement <IconArrowRight size={14} />
          </Link>
        </div>
      </section>

      {/* Comparison */}
      <section className="lp-section" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
        <div className="lp-wrap">
          <h2 className="lp-h2" style={{ fontSize: 26 }}>Comparer les solutions de financement</h2>
          <p className="lp-lede" style={{ fontSize: 15, marginTop: 12, marginBottom: 24, maxWidth: 640 }}>
            Les différences entre location financière, crédit-bail, LLD, LOA et lease-back en un coup d&apos;œil.
          </p>
          <ComparisonTable />
        </div>
      </section>

      {/* FAQ */}
      <section className="lp-section">
        <div className="lp-wrap">
          <div className="mk-measure--sm">
            <h2 className="lp-h2" style={{ fontSize: 26 }}>Questions fréquentes</h2>
            <div className="mk-faq">
              {sector.faq.map((f, i) => (
                <details key={i} className="mk-faq__item" open={i === 0}>
                  <summary className="mk-faq__q">{f.q}</summary>
                  <p className="mk-faq__a">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Ambiance photo band */}
      {ambianceSrc && (
        <section className="lp-section" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <ImageSlot photo={sector.photos.ambiance} src={ambianceSrc} ratio="21 / 9" />
          </div>
        </section>
      )}

      {/* Related + CTA */}
      <section className="lp-section--tight" style={{ borderTop: '1px solid var(--border)' }}>
        <div className="lp-wrap">
          {metiers.length > 0 && (
            <div className="mk-related" style={{ marginBottom: 28 }}>
              <div className="mk-related__label">Métiers de ce secteur</div>
              <div className="mk-related__row">
                {metiers.map((m) => (
                  <Link key={m.slug} href={`/metiers/${m.slug}`} className="card mk-related__card">
                    <span style={{ fontWeight: 600 }}>{m.nav}</span>
                    <IconArrowRight size={14} />
                  </Link>
                ))}
              </div>
            </div>
          )}
          <div className="mk-related">
            <div className="mk-related__label">Autres secteurs</div>
            <div className="mk-related__row">
              {related.map((r) => (
                <Link key={r.slug} href={`/secteurs/${r.slug}`} className="card mk-related__card">
                  <span style={{ fontWeight: 600 }}>{r.name}</span>
                  <IconArrowRight size={14} />
                </Link>
              ))}
            </div>
          </div>
          <CallbackSection
            title="Équipez votre activité dès aujourd'hui."
            lede="Déposez un devis : everlease prépare votre dossier et le présente à des financeurs adaptés à votre activité."
            cta="Financer un équipement"
            origine={`Page secteur · ${sector.nav}`}
          />
        </div>
      </section>
    </main>
  )
}
