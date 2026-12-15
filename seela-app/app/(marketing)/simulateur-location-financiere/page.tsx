import type { Metadata } from 'next'
import Link from 'next/link'
import { SparkleGlyph, IconArrowRight } from '@/components/landing/icons'
import Breadcrumbs from '@/components/marketing/Breadcrumbs'
import Simulator from '@/components/marketing/Simulator'
import { JsonLd, breadcrumbSchema, faqSchema, serviceSchema } from '@/lib/seo/jsonld'
import { SIMULATOR_PATH, formatEuros, simulate } from '@/lib/simulateur'

const TITLE = 'Simulateur location financière : calcul du loyer'
const DESCRIPTION =
  "Calculez gratuitement le loyer mensuel de votre équipement professionnel en location financière, sur 24 à 60 mois, puis faites vérifier votre projet par notre équipe."

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: SIMULATOR_PATH },
  openGraph: { title: TITLE, description: DESCRIPTION, url: SIMULATOR_PATH, type: 'website' },
}

// Exemple du texte, calculé avec le même barème que le simulateur.
const EX = simulate(25_000, 48)!

const FAQ = [
  {
    q: 'Le loyer affiché est-il une offre de financement ?',
    a: "Non. C'est une estimation indicative, calculée à partir d'un barème type pour une entreprise établie. Le loyer définitif dépend de l'étude de votre dossier par le financeur : ancienneté, comptes, type de matériel. Montants HT, hors assurance et services.",
  },
  {
    q: 'Comment est calculé le loyer d’une location financière ?',
    a: "Le loyer mensuel est égal au montant HT du matériel multiplié par un coefficient mensuel. Ce coefficient dépend de la durée du contrat et du montant financé : plus la durée est longue, plus le loyer baisse, mais plus le total des loyers augmente.",
  },
  {
    q: 'Faut-il un apport pour une location financière ?',
    a: "En général, non : la location finance le matériel en totalité. Selon le dossier, le financeur peut demander un premier loyer plus élevé ou une garantie. Notre équipe vous le dit avant toute présentation de votre dossier.",
  },
  {
    q: 'Quelle durée choisir ?',
    a: "Calez la durée sur la durée d'utilisation réelle du matériel. Pour de l'informatique, 36 mois permettent de renouveler un parc avant qu'il ne vieillisse. Pour une machine ou un four qui dure longtemps, 48 à 60 mois allègent le loyer.",
  },
  {
    q: 'Mon entreprise est récente, puis-je utiliser le simulateur ?',
    a: "Oui, mais le résultat est calculé pour une entreprise établie. Une société de moins de deux ans peut être financée à des conditions différentes. Laissez vos coordonnées : notre équipe vous oriente vers les financeurs qui acceptent ce profil.",
  },
  {
    q: 'Et au-delà de 350 000 € HT ?',
    a: "Le simulateur s'arrête à 350 000 € HT. Au-delà, notre équipe étudie votre projet sur mesure : laissez vos coordonnées depuis cette page.",
  },
]

export default function Page() {
  return (
    <>
      <JsonLd data={serviceSchema({ name: TITLE, description: DESCRIPTION, path: SIMULATOR_PATH })} />
      <JsonLd data={faqSchema(FAQ)} />
      <JsonLd data={breadcrumbSchema([{ name: 'Accueil', path: '/' }, { name: 'Simulateur de location financière', path: SIMULATOR_PATH }])} />
      <main>
        <header className="lp-section mk-head" style={{ paddingBottom: 32 }}>
          <div className="lp-wrap">
            <div className="mk-measure">
              <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: 'Simulateur de location financière' }]} />
              <span className="lp-eyebrow" style={{ marginTop: 18 }}><SparkleGlyph size={12} /> Outil gratuit</span>
              <h1 className="lp-h1" style={{ fontSize: 40, marginTop: 18 }}>Simulateur de location financière</h1>
              <p className="lp-lede" style={{ fontSize: 18, marginTop: 18 }}>
                Calculez en quelques secondes le loyer mensuel de votre équipement professionnel, puis faites vérifier votre projet par notre équipe.
              </p>
            </div>
          </div>
        </header>

        <section className="lp-section" style={{ paddingTop: 0 }}>
          <div className="lp-wrap">
            <Simulator />
          </div>
        </section>

        <section className="lp-section" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
          <div className="lp-wrap">
            <div className="mk-article__body" style={{ maxWidth: 820 }}>
              <h2>Comment est calculé votre loyer ?</h2>
              <p>
                En location financière, un financeur achète le matériel que vous avez choisi et vous le loue pour une durée fixe. Le loyer mensuel se calcule simplement : <strong>montant HT du matériel × coefficient mensuel</strong>. Le coefficient dépend de la durée et du montant.
              </p>
              <p>
                Exemple illustratif : pour un équipement de {formatEuros(EX.amount)} € HT sur {EX.months} mois, le coefficient est de {EX.coefficientPct.toLocaleString('fr-FR')} %, soit un loyer d&apos;environ {formatEuros(EX.monthly)} € HT par mois et {formatEuros(EX.total)} € HT de loyers au total. Montants indicatifs, hors assurance et services. Sous réserve d&apos;acceptation du dossier par le financeur.
              </p>
              <h2>Ce que le loyer comprend</h2>
              <ul>
                <li>La mise à disposition du matériel pendant toute la durée du contrat.</li>
                <li>Un loyer fixe, connu dès la signature.</li>
                <li>Hors assurance du matériel, maintenance et services, qui s&apos;ajoutent selon le contrat.</li>
              </ul>
              <h2>Location financière, crédit-bail ou LLD ?</h2>
              <p>
                La <Link href="/solutions/location-financiere">location financière</Link> convient au matériel que vous renouvelez régulièrement. Si vous voulez devenir propriétaire en fin de contrat, regardez le <Link href="/solutions/credit-bail">crédit-bail</Link> ; si vous voulez un loyer qui inclut l&apos;entretien, la <Link href="/solutions/lld">LLD</Link>. Les cinq formules sont côte à côte dans notre <Link href="/solutions">comparatif des financements</Link>.
              </p>
            </div>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap">
            <div className="mk-measure--sm">
              <h2 className="lp-h2" style={{ fontSize: 26 }}>Questions fréquentes</h2>
              <div className="mk-faq">
                {FAQ.map((f, i) => (
                  <details key={i} className="mk-faq__item" open={i === 0}>
                    <summary className="mk-faq__q">{f.q}</summary>
                    <p className="mk-faq__a">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
            <div className="mk-related" style={{ marginTop: 40 }}>
              <div className="mk-related__label">Pour aller plus loin</div>
              <div className="mk-related__row">
                <Link href="/solutions/location-financiere" className="card mk-related__card"><span style={{ fontWeight: 600 }}>La location financière</span><IconArrowRight size={14} /></Link>
                <Link href="/leasing-materiel-professionnel" className="card mk-related__card"><span style={{ fontWeight: 600 }}>Le leasing de matériel</span><IconArrowRight size={14} /></Link>
                <Link href="/secteurs" className="card mk-related__card"><span style={{ fontWeight: 600 }}>Financer par secteur</span><IconArrowRight size={14} /></Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </>
  )
}
