import { registerClient } from '@/lib/mcp/oauth'
import { oauthJson, oauthSecret, preflight } from '@/lib/mcp/oauth-server'

// Enregistrement dynamique d'un client (RFC 7591) : Claude s'enregistre avant de demander l'autorisation.
// Rien n'est stocké : l'identifiant du client est signé et porte ses adresses de retour.
export const dynamic = 'force-dynamic'
export const OPTIONS = preflight

export async function POST(req: Request) {
  const secret = oauthSecret()
  if (!secret) return oauthJson({ error: 'server_error', error_description: 'Configuration serveur incomplète.' }, 503)
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return oauthJson({ error: 'invalid_client_metadata', error_description: 'JSON illisible.' }, 400)
  }
  const r = registerClient(secret, body)
  if (!r.ok) return oauthJson({ error: r.error, error_description: r.description }, 400)
  return oauthJson({
    client_id: r.clientId, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: r.name, redirect_uris: r.uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, 201)
}
