import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Vos commerciaux vendent. Nous montons le financement.'

export default function Image() {
  return renderOgImage({ kicker: 'Distributeurs et fournisseurs', title: 'Vos commerciaux vendent. Nous montons le financement.' })
}
