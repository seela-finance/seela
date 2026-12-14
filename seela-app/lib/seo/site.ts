// Centralised SEO/site constants. Single source of truth for canonical URL,
// brand name and the marketing route map (used by the nav, sitemap and JSON-LD).

// Canonical production domain. The apex (everlease.fr) 308-redirects to www,
// so www is the indexable host — canonicals, sitemap and JSON-LD must use it.
export const SITE_URL = 'https://www.everlease.fr'
export const SITE_NAME = 'everlease'
export const SITE_TAGLINE = 'Le financement locatif des équipements professionnels'
export const CONTACT_EMAIL = 'contact@everlease.fr'

/** Absolute URL helper — keeps canonical/OG/sitemap URLs consistent. */
export function absoluteUrl(path = ''): string {
  if (!path) return SITE_URL
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`
}

// Dates de dernière modification réelle du contenu, lues par app/sitemap.ts.
// Un lastmod égal à la date du build (le même partout) est ignoré par Google :
// mettez à jour la date de la famille de pages quand son contenu change.
export const CONTENT_UPDATED = {
  home: '2026-12-10',
  hubs: '2026-12-10',
  distributeurs: '2026-12-10',
  quiSommesNous: '2026-12-10',
  politiqueEmail: '2026-11-30',
  pillars: '2026-12-10',
  solutions: '2026-12-10',
  sectors: '2026-12-10',
  metiers: '2026-12-10',
  simulateur: '2026-12-15',
} as const
