import type { Metadata } from 'next'
import LandingPage from '@/components/landing/LandingPage'
import { JsonLd, faqSchema } from '@/lib/seo/jsonld'
import { HOME_FAQ } from '@/lib/seo/home'
import './landing.css'

export const metadata: Metadata = {
  // Title orienté requête (la home reçoit l'essentiel du trafic de recherche) ;
  // l'accroche « Payez vos équipements au rythme de votre activité » reste le H1.
  title: { absolute: 'Financement locatif de matériel professionnel | everlease' },
  description:
    "Déposez un devis : everlease prépare votre dossier de financement locatif et le présente aux financeurs adaptés. Location financière, crédit-bail, LLD.",
}

// The nav (MarketingNav) fetches the session client-side, so the landing needs
// no server-side cookie read and can stay static.
export default function Home() {
  return (
    <>
      <JsonLd data={faqSchema(HOME_FAQ)} />
      <LandingPage />
    </>
  )
}
