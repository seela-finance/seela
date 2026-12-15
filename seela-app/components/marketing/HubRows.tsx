// Liste des pages hub (solutions, métiers, blog) en rangées à filets, la
// règle Aurore pour les listes : un kicker, le titre (titre de section pour
// le SEO), une phrase, une mention à droite (loyer d'exemple, temps de
// lecture) et la flèche.
import Link from 'next/link'
import { IconArrowRight } from '@/components/landing/icons'

export type HubRow = { href: string; title: string; desc: string; kicker?: string; meta?: string }

export default function HubRows({ items, as: H = 'h2' }: { items: HubRow[]; as?: 'h2' | 'h3' }) {
  return (
    <ul className="mk-hubrows">
      {items.map((it) => (
        <li key={it.href}>
          <Link href={it.href} className="mk-hubrows__row">
            <span className="mk-hubrows__main">
              {it.kicker && <span className="mk-hubrows__kicker">{it.kicker}</span>}
              <H className="mk-hubrows__title">{it.title}</H>
              <span className="mk-hubrows__desc">{it.desc}</span>
            </span>
            {it.meta && <span className="mk-hubrows__meta mono">{it.meta}</span>}
            <span className="mk-hubrows__go" aria-hidden="true"><IconArrowRight size={16} /></span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
