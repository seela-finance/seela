import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'
import { SECTORS, getSector } from '@/lib/seo/sectors'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Financement par secteur, everlease'

export function generateStaticParams() {
  return SECTORS.map((s) => ({ slug: s.slug }))
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const sec = getSector((await params).slug)
  return renderOgImage({ kicker: 'Financement par secteur', title: sec?.metaTitle ?? 'Financement locatif' })
}
