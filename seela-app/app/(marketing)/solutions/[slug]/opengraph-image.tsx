import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'
import { SOLUTIONS, getSolution } from '@/lib/seo/solutions'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Solution de financement everlease'

export function generateStaticParams() {
  return SOLUTIONS.map((s) => ({ slug: s.slug }))
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const sol = getSolution((await params).slug)
  return renderOgImage({ kicker: 'Solution de financement', title: sol?.metaTitle ?? 'Financement locatif' })
}
