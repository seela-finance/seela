import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Les guides du financement locatif professionnel.'

export default function Image() {
  return renderOgImage({ kicker: 'Guides', title: 'Les guides du financement locatif professionnel.' })
}
