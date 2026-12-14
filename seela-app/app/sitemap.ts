import type { MetadataRoute } from 'next'
import { SITE_URL, CONTENT_UPDATED } from '@/lib/seo/site'
import { SOLUTIONS } from '@/lib/seo/solutions'
import { SECTORS } from '@/lib/seo/sectors'
import { METIERS } from '@/lib/seo/metiers'
import { PILLARS } from '@/lib/seo/pillars'
import { publishedArticles } from '@/lib/seo/blog'

// Auto-generated sitemap.xml. Lists the public, indexable marketing pages.
// Authenticated (/app/*) and auth routes are intentionally excluded.
export default function sitemap(): MetadataRoute.Sitemap {
  const d = (key: keyof typeof CONTENT_UPDATED) => new Date(CONTENT_UPDATED[key])
  const articles = publishedArticles()
  // Le hub du blog change quand un article est publié ou mis à jour
  const blogUpdated = articles.reduce(
    (latest, a) => (new Date(a.dateModified) > latest ? new Date(a.dateModified) : latest),
    d('hubs'),
  )

  const staticPages: MetadataRoute.Sitemap = [
    { url: SITE_URL, lastModified: d('home'), changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE_URL}/solutions`, lastModified: d('hubs'), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/secteurs`, lastModified: d('hubs'), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/metiers`, lastModified: d('hubs'), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/distributeurs`, lastModified: d('distributeurs'), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/qui-sommes-nous`, lastModified: d('quiSommesNous'), changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/simulateur-location-financiere`, lastModified: d('simulateur'), changeFrequency: 'monthly', priority: 0.9 },
    { url: `${SITE_URL}/blog`, lastModified: blogUpdated, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${SITE_URL}/politique-email`, lastModified: d('politiqueEmail'), changeFrequency: 'yearly', priority: 0.2 },
    ...PILLARS.map((p) => ({
      url: `${SITE_URL}/${p.slug}`,
      lastModified: d('pillars'),
      changeFrequency: 'monthly' as const,
      priority: 0.9,
    })),
  ]

  const solutionPages: MetadataRoute.Sitemap = SOLUTIONS.map((s) => ({
    url: `${SITE_URL}/solutions/${s.slug}`,
    lastModified: d('solutions'),
    changeFrequency: 'monthly',
    priority: 0.7,
  }))

  const sectorPages: MetadataRoute.Sitemap = SECTORS.map((s) => ({
    url: `${SITE_URL}/secteurs/${s.slug}`,
    lastModified: d('sectors'),
    changeFrequency: 'monthly',
    priority: 0.7,
  }))

  const metierPages: MetadataRoute.Sitemap = METIERS.map((m) => ({
    url: `${SITE_URL}/metiers/${m.slug}`,
    lastModified: d('metiers'),
    changeFrequency: 'monthly',
    priority: 0.7,
  }))

  const articlePages: MetadataRoute.Sitemap = articles.map((a) => ({
    url: `${SITE_URL}/blog/${a.slug}`,
    lastModified: new Date(a.dateModified),
    changeFrequency: 'monthly',
    priority: 0.6,
  }))

  return [...staticPages, ...solutionPages, ...sectorPages, ...metierPages, ...articlePages]
}
