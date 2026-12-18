import { authServerMetadata } from '@/lib/mcp/oauth'
import { oauthJson, originOf, preflight } from '@/lib/mcp/oauth-server'

// Métadonnées du serveur d'autorisation (RFC 8414), lues par Claude pour connecter le serveur MCP.
export const dynamic = 'force-dynamic'
export const GET = (req: Request) => oauthJson(authServerMetadata(originOf(req)))
export const OPTIONS = preflight
