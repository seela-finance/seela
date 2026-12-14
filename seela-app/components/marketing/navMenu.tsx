// Contenu des méga-menus de la nav (MarketingNav) : pictos et lignes de
// description courtes. Les libellés et les URL viennent des données SEO
// (lib/seo/*) pour que la nav, le pied de page et les pages restent alignés.
// Règles de vérité : aucun délai de financement promis, aucun financeur nommé.
import type { ReactNode } from 'react'
import {
  IconBook, IconCalendar, IconCamera, IconCoins, IconCompare, IconDoc, IconDumbbell,
  IconBread, IconFactory, IconKey, IconLaptop, IconMedical, IconRefresh, IconResto,
  IconShield, IconStore, IconTool, IconTruck, IconUser,
} from '@/components/landing/icons'
import { SOLUTIONS } from '@/lib/seo/solutions'
import { SECTORS } from '@/lib/seo/sectors'
import { METIERS } from '@/lib/seo/metiers'

export type MenuLink = { href: string; label: string; desc?: string; icon?: ReactNode }

const SOLUTION_META: Record<string, { desc: string; icon: ReactNode }> = {
  'location-financiere': { desc: 'Un loyer fixe, renouvelez le matériel en fin de contrat', icon: <IconRefresh size={18} /> },
  'credit-bail': { desc: 'Un loyer, puis la possibilité de racheter le bien', icon: <IconDoc size={18} /> },
  lld: { desc: 'Un loyer qui peut inclure entretien et services', icon: <IconCalendar size={18} /> },
  loa: { desc: "Louer avec une option d'achat en fin de contrat", icon: <IconKey size={18} /> },
  leaseback: { desc: 'Céder un matériel déjà payé et le louer', icon: <IconCoins size={18} /> },
}

export const SOLUTION_LINKS: MenuLink[] = SOLUTIONS.map((s) => ({
  href: `/solutions/${s.slug}`,
  label: s.nav,
  desc: SOLUTION_META[s.slug]?.desc,
  icon: SOLUTION_META[s.slug]?.icon,
}))

export const GUIDE_LINKS: MenuLink[] = [
  { href: '/solutions', label: 'Comparer les financements', desc: 'Les cinq formules côte à côte', icon: <IconCompare size={18} /> },
  { href: '/financement-materiel-professionnel', label: 'Financement matériel pro', desc: "Toutes les façons de s'équiper sans tout payer", icon: <IconTool size={18} /> },
  { href: '/leasing-materiel-professionnel', label: 'Leasing matériel pro', desc: 'Fonctionnement, coûts et dossier', icon: <IconLaptop size={18} /> },
  { href: '/courtier-financement-equipement-professionnel', label: 'Courtier en financement', desc: 'Un seul dossier, présenté aux financeurs adaptés', icon: <IconUser size={18} /> },
  { href: '/blog', label: 'Blog', desc: 'Guides pratiques pour choisir', icon: <IconBook size={18} /> },
]

const SECTOR_ICON: Record<string, ReactNode> = {
  'chr-hotellerie-restauration': <IconResto size={18} />,
  'sante-cabinets-medicaux': <IconMedical size={18} />,
  'btp-construction': <IconTool size={18} />,
  'commerce-retail': <IconStore size={18} />,
  'industrie-production': <IconFactory size={18} />,
  'transport-logistique': <IconTruck size={18} />,
  'boulangerie-patisserie': <IconBread size={18} />,
  'salles-de-sport-fitness': <IconDumbbell size={18} />,
  'securite-surveillance': <IconShield size={18} />,
  'audiovisuel-production': <IconCamera size={18} />,
}

export const SECTOR_LINKS: MenuLink[] = SECTORS.map((s) => ({
  href: `/secteurs/${s.slug}`,
  label: s.nav,
  icon: SECTOR_ICON[s.slug],
}))

export const METIER_LINKS: MenuLink[] = METIERS.map((m) => ({
  href: `/metiers/${m.slug}`,
  label: m.nav,
}))
