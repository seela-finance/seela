import type { Metadata } from 'next'
import { SparkleGlyph } from '@/components/landing/icons'
import Breadcrumbs from '@/components/marketing/Breadcrumbs'
import { JsonLd, breadcrumbSchema } from '@/lib/seo/jsonld'
import { absoluteUrl } from '@/lib/seo/site'
import { METIERS } from '@/lib/seo/metiers'
import { getSector } from '@/lib/seo/sectors'
import { exampleFigures } from '@/lib/seo/examples'
import HubRows from '@/components/marketing/HubRows'
import CallbackSection from '@/components/marketing/CallbackSection'

export const metadata: Metadata = {
  title: "Financer le matériel de votre métier",
  description:
    "Pilates, CrossFit, hôtel, institut de beauté, coiffure, kiné, vétérinaire, garage : financez le matériel de votre métier en leasing, sans apport.",
  alternates: { canonical: '/metiers' },
  openGraph: {
    title: "Financer le matériel de votre métier",
    description:
      "Des solutions de financement locatif adaptées au matériel précis de votre métier.",
    url: '/metiers',
  },
}

function collectionSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Financement de matériel par métier',
    url: absoluteUrl('/metiers'),
    hasPart: METIERS.map((m) => ({
      '@type': 'WebPage',
      name: m.name,
      url: absoluteUrl(`/metiers/${m.slug}`),
    })),
  }
}

export default function MetiersHub() {
  return (
    <>
      <JsonLd data={collectionSchema()} />
      <JsonLd data={breadcrumbSchema([
        { name: 'Accueil', path: '/' },
        { name: 'Métiers', path: '/metiers' },
      ])} />

      <main>
        <header className="lp-section mk-head" style={{ paddingBottom: 32 }}>
          <div className="lp-wrap">
            <div className="mk-measure">
              <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: 'Métiers' }]} />
              <span className="lp-eyebrow" style={{ marginTop: 18 }}><SparkleGlyph size={12} /> Par métier</span>
              <h1 className="lp-h1" style={{ fontSize: 40, marginTop: 18 }}>Financer le matériel de votre métier</h1>
              <p className="lp-lede" style={{ fontSize: 18, marginTop: 18, maxWidth: 680 }}>
                Chaque métier a son matériel et ses contraintes. Retrouvez le financement adapté à l&apos;équipement précis de votre activité — et l&apos;estimation de votre loyer.
              </p>
            </div>
          </div>
        </header>

        <section className="lp-section" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <HubRows items={METIERS.map((m) => {
              const fig = exampleFigures(m.example)
              return {
                href: `/metiers/${m.slug}`,
                kicker: getSector(m.parentSectorSlug)?.nav,
                title: m.h1,
                desc: m.tagline,
                meta: fig ? `≈ ${fig.monthlyLabel} € HT/mois` : undefined,
              }
            })} />
            <p className="mk-legal" style={{ marginTop: 16 }}>Loyers d&apos;exemples illustratifs, hors assurance et services. Sous réserve d&apos;acceptation du dossier par le financeur.</p>
          </div>
        </section>

        <section className="lp-section--tight">
          <div className="lp-wrap">
          <CallbackSection
            title="Votre métier n'est pas listé ?"
            lede="Si c'est un actif physique professionnel, ça se finance. Déposez un devis pour vérifier votre éligibilité."
            cta="Estimer mon financement"
            ctaHref="/simulateur-location-financiere"
            origine={"Page Métiers"}
            flush
          />
          </div>
        </section>
      </main>
    </>
  )
}
