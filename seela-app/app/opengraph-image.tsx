import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'everlease : payez vos équipements au rythme de votre activité'

export default function Image() {
  return renderOgImage({ kicker: 'Financement locatif professionnel', title: 'Payez vos équipements au rythme de votre activité.' })
}
