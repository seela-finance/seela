import type { Metadata } from 'next'
import { Inter, Bricolage_Grotesque, JetBrains_Mono } from 'next/font/google'
import './globals.css'
import Analytics from '@/components/Analytics'
import { SITE_NAME, SITE_URL } from '@/lib/seo/site'
import { JsonLd, organizationSchema } from '@/lib/seo/jsonld'
import DemoBanner from '@/components/DemoBanner'
import { DEMO_MODE } from '@/lib/demo'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
})

// Design system v2 : Bricolage Grotesque pour les titres, JetBrains Mono pour
// les montants et kickers. Consommées par `.lp` (app/landing.css) et par
// app/globals.css (app authentifiée) via --font-display et --font-mono.
const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-bricolage',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
})

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Financement locatif de matériel professionnel | everlease',
    template: `%s | ${SITE_NAME}`,
  },
  description: 'Financement locatif d\'équipements professionnels. Déposez un devis, everlease prépare votre dossier et le présente aux financeurs adaptés à votre projet.',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'fr_FR',
    siteName: SITE_NAME,
    url: SITE_URL,
  },
  twitter: { card: 'summary_large_image' },
  ...(DEMO_MODE ? { robots: { index: false, follow: false } } : {}),
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${inter.variable} ${bricolage.variable} ${jetbrainsMono.variable} h-full`}>
      <body className="min-h-full flex flex-col">
        {DEMO_MODE && <DemoBanner />}
        <JsonLd data={organizationSchema()} />
        {children}
        <Analytics />
      </body>
    </html>
  )
}
