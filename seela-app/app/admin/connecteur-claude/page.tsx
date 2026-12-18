import { cookies } from 'next/headers'
import { requireCapability } from '@/lib/admin'
import { verify, type AuthRequest } from '@/lib/mcp/oauth'
import { nowS, oauthSecret, REQUEST_COOKIE } from '@/lib/mcp/oauth-server'
import { Section } from '@/components/admin/ui'
import { authorizeClaudeAction, denyClaudeAction } from './actions'

// Page de consentement du connecteur Claude (OAuth du serveur MCP, docs/mcp-transmission.md).
// On y arrive depuis Claude, après connexion à everlease : réservée aux membres qui décident des dossiers.

export default async function ConnecteurClaudePage({ searchParams }: { searchParams: Promise<{ expire?: string }> }) {
  const admin = await requireCapability('decide_requests')
  const { expire } = await searchParams
  const request = verify<AuthRequest>(oauthSecret(), (await cookies()).get(REQUEST_COOKIE)?.value, 'request', nowS())

  return (
    <div>
      <div className="h-12 flex items-center px-6 border-b" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <span className="text-sm font-medium" style={{ color: 'var(--ink)' }}>Connecteur Claude</span>
      </div>
      <div className="px-4 sm:px-6 py-6 max-w-xl">
        {!request ? (
          <p className="ev-alert ev-alert--danger">
            {expire ? 'La demande a expiré.' : 'Aucune demande de connexion en cours.'} Relancez la connexion du connecteur everlease depuis Claude.
          </p>
        ) : (
          <Section title="Autoriser Claude">
            <div className="px-4 py-4 space-y-4 text-sm" style={{ color: 'var(--ink-2)' }}>
              <p style={{ color: 'var(--ink)' }}>
                <strong>{request.n}</strong> demande à agir en votre nom ({admin.name}) sur la transmission des dossiers aux financeurs.
              </p>
              <ul className="list-disc pl-5 space-y-1">
                <li>Lire les dossiers en cours et l’état des envois à chaque financeur.</li>
                <li>Ajouter un financeur, joindre une note de crédit, créer les liens de partage.</li>
                <li>Noter un envoi et la réponse d’un financeur.</li>
              </ul>
              <p>Aucun email ne part : Claude prépare les messages, vous les envoyez. Chaque action est inscrite à votre nom dans le journal. L’accès dure 30 jours sans usage et s’arrête si vous quittez l’équipe.</p>
              <div className="flex flex-wrap gap-3 pt-1">
                <form action={authorizeClaudeAction}><button type="submit" className="ev-btn ev-btn--primary">Autoriser</button></form>
                <form action={denyClaudeAction}><button type="submit" className="ev-btn ev-btn--ghost">Refuser</button></form>
              </div>
            </div>
          </Section>
        )}
      </div>
    </div>
  )
}
