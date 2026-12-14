import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Location financière, crédit-bail, LLD, LOA, lease-back : comparez.'

export default function Image() {
  return renderOgImage({ kicker: 'Solutions de financement', title: 'Location financière, crédit-bail, LLD, LOA, lease-back : comparez.' })
}
