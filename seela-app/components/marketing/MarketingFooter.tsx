// Pied de page commun (landing, Solutions, Secteurs), structure du canvas v2.
// Liens internes vers toutes les pages Solutions et Secteurs (silo SEO), rendus
// côté serveur.
import Link from 'next/link'
import Brand from '@/components/landing/Brand'
import { SOLUTIONS } from '@/lib/seo/solutions'
import { SECTORS } from '@/lib/seo/sectors'
import { METIERS } from '@/lib/seo/metiers'
import { PILLARS } from '@/lib/seo/pillars'

// Page LinkedIn d'everlease. Le lien n'est affiché que si l'URL est renseignée.
const LINKEDIN_URL = 'https://www.linkedin.com/company/everlease'

// Libellés courts pour les pages money dans le footer.
const PILLAR_LABELS: Record<string, string> = {
  'financement-materiel-professionnel': 'Financement matériel pro',
  'leasing-materiel-professionnel': 'Leasing matériel pro',
  'courtier-financement-equipement-professionnel': 'Courtier en financement',
}

export default function MarketingFooter() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot__grid">
          <div className="foot__col">
            <Brand />
            <p className="small" style={{ margin: '8px 0 0', color: 'var(--ink-2)', maxWidth: 300 }}>Financement locatif d&apos;équipements professionnels. Un seul dossier, présenté aux financeurs adaptés.</p>
            {LINKEDIN_URL && (
              <a className="foot__social" href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" aria-label="everlease sur LinkedIn">
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg>
                <span>LinkedIn</span>
              </a>
            )}
          </div>
          <div className="foot__col">
            <div className="foot__lbl">Financement</div>
            <Link href="/solutions">Tous les financements</Link>
            <Link href="/simulateur-location-financiere">Simulateur de loyer</Link>
            {PILLARS.map((p) => (
              <Link key={p.slug} href={`/${p.slug}`}>{PILLAR_LABELS[p.slug] ?? p.metaTitle}</Link>
            ))}
            {SOLUTIONS.map((s) => (
              <Link key={s.slug} href={`/solutions/${s.slug}`}>{s.nav}</Link>
            ))}
          </div>
          <div className="foot__col">
            <div className="foot__lbl">Secteurs</div>
            <Link href="/secteurs">Tous les secteurs</Link>
            {SECTORS.map((s) => (
              <Link key={s.slug} href={`/secteurs/${s.slug}`}>{s.nav}</Link>
            ))}
          </div>
          <div className="foot__col">
            <div className="foot__lbl">Métiers</div>
            <Link href="/metiers">Tous les métiers</Link>
            {METIERS.map((m) => (
              <Link key={m.slug} href={`/metiers/${m.slug}`}>{m.nav}</Link>
            ))}
          </div>
          <div className="foot__col">
            <div className="foot__lbl">everlease</div>
            <Link href="/">Accueil</Link>
            <Link href="/#comment">Comment ça marche</Link>
            <Link href="/blog">Blog</Link>
            <Link href="/qui-sommes-nous">Qui sommes-nous</Link>
            <Link href="/distributeurs">Distributeurs</Link>
            <Link href="/#financeurs">Financeurs</Link>
            <Link href="/auth">Se connecter</Link>
            <Link href="/auth">Déposer un devis</Link>
          </div>
        </div>
        <div className="foot__legal">
          <p className="legal" style={{ margin: 0 }}>Les montants affichés sur cette page sont des exemples illustratifs, hors assurance et services. Tout financement est soumis à l&apos;acceptation du dossier par le financeur, qui fixe seul ses conditions.</p>
        </div>
        <div className="foot__bottom legal">
          <span>© 2026 everlease</span>
          <span><Link href="/mentions-legales">Mentions légales</Link> · <Link href="/confidentialite">Confidentialité</Link> · <Link href="/politique-email">Politique email</Link></span>
        </div>
      </div>
    </footer>
  )
}
