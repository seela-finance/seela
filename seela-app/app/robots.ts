import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/seo/site'
import { DEMO_MODE } from '@/lib/demo'

// robots.txt — allow crawling of public pages, disallow authenticated areas
// and API routes. Points crawlers to the sitemap.
export default function robots(): MetadataRoute.Robots {
  // Démo : rien n'est indexé
  if (DEMO_MODE) return { rules: { userAgent: '*', disallow: '/' } }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/app/', '/admin', '/auth', '/api/'],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}
