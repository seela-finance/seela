import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Dix ans à financer des équipements.'

export default function Image() {
  return renderOgImage({ kicker: 'Qui sommes-nous', title: 'Dix ans à financer des équipements.' })
}
