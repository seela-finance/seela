import { OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from '@/lib/seo/og'
import { publishedArticles, getArticle } from '@/lib/seo/blog'

export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE
export const alt = 'Guide everlease'

export function generateStaticParams() {
  return publishedArticles().map((a) => ({ slug: a.slug }))
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const article = getArticle((await params).slug)
  return renderOgImage({ kicker: 'Guide', title: article?.title ?? 'Financement locatif' })
}
