import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Le bon financement pour le matériel de votre secteur.'

export default function Image() {
  return renderOgImage({ kicker: 'Financement par secteur', title: 'Le bon financement pour le matériel de votre secteur.' })
}
