import { protectedResourceMetadata } from '@/lib/mcp/oauth'
import { oauthJson, originOf, preflight } from '@/lib/mcp/oauth-server'

// Métadonnées de la ressource protégée (RFC 9728) : /api/mcp et le serveur d'autorisation qui la protège.
export const dynamic = 'force-dynamic'
export const GET = (req: Request) => oauthJson(protectedResourceMetadata(originOf(req)))
export const OPTIONS = preflight
