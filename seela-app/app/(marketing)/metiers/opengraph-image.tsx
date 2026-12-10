import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Financer le matériel de votre métier.'

export default function Image() {
  return renderOgImage({ kicker: 'Financement par métier', title: 'Financer le matériel de votre métier.' })
}
