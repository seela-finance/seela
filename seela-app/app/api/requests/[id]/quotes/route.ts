import { clientRoute } from '@/lib/client-route'
import { addClientQuote } from '@/lib/client-quotes'

// Un long devis peut demander plusieurs minutes de lecture
export const maxDuration = 300

// Ajouter un devis au brouillon (plusieurs devis par dossier) : le fichier est déjà déposé chez le client,
// le serveur le lit avec l'IA et enregistre ses lignes.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
  return clientRoute(id, async ({ userId, db }) => {
    const { quote, items } = await addClientQuote(db, userId, id, body.documentUrl)
    return { quote, items }
  })
}
