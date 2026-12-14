// Pied de page commun (landing, Solutions, Secteurs), structure du canvas v2.
// Liens internes vers toutes les pages Solutions et Secteurs (silo SEO), rendus
// côté serveur.
import Link from 'next/link'
import Brand from '@/components/landing/Brand'
import { SOLUTIONS } from '@/lib/seo/solutions'
import { SECTORS } from '@/lib/seo/sectors'
import { METIERS } from '@/lib/seo/metiers'
import { PILLARS } from '@/lib/seo/pillars'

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
            <p className="legal" style={{ margin: '6px 0 0' }}>Location financière · Crédit-bail · LLD · LOA · Lease-back</p>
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
