import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'
import { METIERS, getMetier } from '@/lib/seo/metiers'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Financement par métier, everlease'

export function generateStaticParams() {
  return METIERS.map((m) => ({ slug: m.slug }))
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const metier = getMetier((await params).slug)
  return renderOgImage({ kicker: 'Financement par métier', title: metier?.metaTitle ?? 'Financement locatif' })
}
