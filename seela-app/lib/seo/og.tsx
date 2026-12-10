import { ImageResponse } from 'next/og'

// Images de partage (og:image, 1200 x 630) au design system « Aurore » :
// papier froid, encre, une scène en dégradé cobalt à droite, la voûte + « everlease ».
// Générées au build pour chaque page (fichiers opengraph-image.tsx des routes).

export const OG_SIZE = { width: 1200, height: 630 }
export const OG_CONTENT_TYPE = 'image/png'

const MARK_D =
  'M16 100 A44 44 0 0 1 104 100 L67.86 100 L78.29 86.72 Q82 82 77.15 78.47 L64.85 69.53 Q60 66 55.15 69.53 L42.85 78.47 Q38 82 41.71 86.72 L52.14 100 Z'

// Polices du design system, chargées depuis Google Fonts au build.
// En cas d'échec réseau, la police par défaut prend le relais : l'image reste générée.
async function loadFont(family: string, weight: number, text: string): Promise<ArrayBuffer | null> {
  try {
    const url = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}:wght@${weight}&text=${encodeURIComponent(text)}`
    const css = await (await fetch(url)).text()
    const src = css.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/)
    if (!src) return null
    const res = await fetch(src[1])
    return res.ok ? await res.arrayBuffer() : null
  } catch {
    return null
  }
}

export async function renderOgImage({ kicker, title }: { kicker: string; title: string }) {
  const display = title.length > 90 ? `${title.slice(0, 87).trimEnd()}…` : title
  const [bricolage, inter, mono] = await Promise.all([
    loadFont('Bricolage Grotesque', 600, display),
    loadFont('Inter', 600, 'everlease.fr'),
    loadFont('JetBrains Mono', 500, kicker.toUpperCase()),
  ])
  const fonts = [
    bricolage && { name: 'Bricolage', data: bricolage, weight: 600 as const, style: 'normal' as const },
    inter && { name: 'Inter', data: inter, weight: 600 as const, style: 'normal' as const },
    mono && { name: 'Mono', data: mono, weight: 500 as const, style: 'normal' as const },
  ].filter(Boolean) as { name: string; data: ArrayBuffer; weight: 500 | 600; style: 'normal' }[]

  const titleSize = display.length > 60 ? 58 : display.length > 40 ? 66 : 76

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#F2F3F4', padding: 40 }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '24px 40px 24px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
            <svg width="52" height="26" viewBox="16 56 88 44">
              <path d={MARK_D} fill="#141517" />
            </svg>
            <span style={{ fontFamily: 'Inter', fontWeight: 600, fontSize: 34, letterSpacing: '-0.03em', color: '#141517', lineHeight: 1 }}>
              everlease
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <span style={{ fontFamily: 'Mono', fontSize: 20, letterSpacing: '0.08em', color: '#6B6F76' }}>{kicker.toUpperCase()}</span>
            <span style={{ fontFamily: 'Bricolage', fontWeight: 600, fontSize: titleSize, lineHeight: 1.04, letterSpacing: '-0.025em', color: '#141517' }}>
              {display}
            </span>
          </div>
          <span style={{ fontFamily: 'Inter', fontSize: 22, color: '#45484D' }}>everlease.fr</span>
        </div>
        <div
          style={{
            width: 330,
            borderRadius: 28,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundImage: 'linear-gradient(160deg, #1F3BFF 0%, #7D8CFF 55%, #FFF4E5 100%)',
          }}
        >
          <svg width="200" height="100" viewBox="16 56 88 44">
            <path d={MARK_D} fill="#F2F3F4" />
          </svg>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: fonts.length ? fonts : undefined },
  )
}
