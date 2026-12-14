// Photos des pages secteurs présentes dans public/secteurs/<slug>-<type>.jpg.
// La page n'affiche un emplacement photo que si le fichier existe : sinon Google
// voit une image en 404 et le visiteur un cadre « Photo à remplacer ».
// Liste tenue à la main (pas de lecture du disque à l'exécution, absente des
// fonctions Vercel) ; un test unitaire vérifie qu'elle colle au dossier public.
// Un secteur a ses trois photos (hero, equipement, ambiance) ou aucune. Ajouter des
// photos : déposer les trois fichiers, puis ajouter le slug ici.
export type SectorPhotoKind = 'hero' | 'equipement' | 'ambiance'

export const SECTORS_WITH_PHOTOS: readonly string[] = [
  'chr-hotellerie-restauration',
  'sante-cabinets-medicaux',
  'btp-construction',
  'commerce-retail',
  'industrie-production',
  'transport-logistique',
]

export function hasSectorPhoto(slug: string): boolean {
  return SECTORS_WITH_PHOTOS.includes(slug)
}
