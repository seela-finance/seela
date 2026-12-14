import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'
import { getPillar } from '@/lib/seo/pillars'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'everlease, financement de matériel professionnel'

export default function Image() {
  return renderOgImage({ kicker: 'Financement de matériel', title: getPillar('courtier-financement-equipement-professionnel')?.metaTitle ?? 'Financement locatif' })
}
