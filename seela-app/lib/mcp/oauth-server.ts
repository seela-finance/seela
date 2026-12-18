import 'server-only'
import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'

// Côté serveur de l'OAuth MCP (lib/mcp/oauth.ts) : secret, cookie de la demande en cours, réponses JSON.

/**
 * Secret de signature : MCP_OAUTH_SECRET s'il est posé, sinon dérivé de la clé service role (comme les liens de
 * partage). Le changer révoque tous les clients et jetons : chacun reconnecte le connecteur.
 */
export function oauthSecret(): string {
  const own = process.env.MCP_OAUTH_SECRET
  if (own) return own
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return key ? createHmac('sha256', key).update('everlease-mcp-oauth-v1').digest('base64url') : ''
}

export const nowS = () => Math.floor(Date.now() / 1000)

/** Demande d'autorisation gardée le temps de la connexion et du consentement. */
export const REQUEST_COOKIE = 'ev_mcp_oauth'

/** Origine publique de la requête (prod, preview ou local) : sert d'émetteur et d'adresse de la ressource. */
export const originOf = (req: Request) => new URL(req.url).origin

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }

export const oauthJson = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } })

export const preflight = () => new Response(null, { status: 204, headers: CORS })
