import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import type { Admin } from '@/lib/admin'
import { can, isAdminRole, type AdminRole } from '@/lib/admin-roles'
import { handleRpc, memberForBearer, type RpcResponse } from '@/lib/mcp/protocol'
import { accessUser } from '@/lib/mcp/oauth'
import { nowS, oauthSecret, originOf, preflight } from '@/lib/mcp/oauth-server'
import { MCP_INSTRUCTIONS, TRANSMISSION_TOOLS } from '@/lib/mcp/transmission-tools'
import { DOSSIER_TOOLS } from '@/lib/mcp/dossier-tools'
import { PIECES_TOOLS } from '@/lib/mcp/pieces-tools'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import type { OpsCtx } from '@/lib/transmission-ops'

// Serveur MCP everlease (transport HTTP, réponses JSON, sans session) : transmission des dossiers aux financeurs
// et pièces des dossiers depuis Claude. Deux accès, au nom d'un membre de l'équipe qui a le droit « décider des dossiers » (actions faites et
// journalisées à son nom) : connexion OAuth (connecteur Claude Desktop / claude.ai, lib/mcp/oauth.ts) ou jeton
// personnel (Claude Code, EVERLEASE_MCP_KEYS : user_id et empreinte du jeton).
// Voir docs/mcp-transmission.md.
export const dynamic = 'force-dynamic'
// Lecture d'un devis par Claude (creer_dossier) : plus longue que les autres outils
export const maxDuration = 120

const TOOLS = [...TRANSMISSION_TOOLS, ...PIECES_TOOLS, ...DOSSIER_TOOLS]
const SERVER = { name: 'everlease', version: '1.2.0', instructions: MCP_INSTRUCTIONS }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex')
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))


async function teamMember(db: ReturnType<typeof createAdminClient>, userId: string): Promise<Admin | null> {
  const { data } = await db.from('admins').select('*').eq('user_id', userId).maybeSingle()
  if (!data) return null
  const role: AdminRole = data.role == null ? 'admin' : isAdminRole(data.role) ? data.role : 'commercial'
  const { data: u } = await db.auth.admin.getUserById(userId)
  return { userId, name: data.name, email: u?.user?.email ?? '', role }
}

/** 401 qui indique à Claude où trouver le serveur d'autorisation (RFC 9728 §5.1). */
const unauthorized = (req: Request) => NextResponse.json({ error: 'Non autorisé' }, {
  status: 401,
  headers: { 'WWW-Authenticate': `Bearer resource_metadata="${originOf(req)}/.well-known/oauth-protected-resource/api/mcp"` },
})

export async function POST(req: Request) {
  const header = req.headers.get('authorization')
  const userId = accessUser(oauthSecret(), header, nowS()) ?? memberForBearer(header, process.env.EVERLEASE_MCP_KEYS, sha256Hex, equal)
  if (!userId) return unauthorized(req)
  if (!isServiceRoleConfigured()) return json({ error: SERVICE_ROLE_MISSING_MESSAGE }, 503)

  const db = createAdminClient()
  const admin = await teamMember(db, userId)
  if (!admin || !can(admin.role, 'decide_requests')) return json({ error: 'Membre de l’équipe introuvable ou sans le droit de décider des dossiers' }, 403)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON illisible' } }, 400)
  }
  const ctx: OpsCtx = { db, admin }
  const messages = Array.isArray(body) ? body : [body]
  const replies = (await Promise.all(messages.map(m => handleRpc(m, TOOLS, ctx, SERVER)))).filter((r): r is RpcResponse => r !== null)
  // Notifications seules (ex. notifications/initialized) : accusé sans corps
  if (replies.length === 0) return new Response(null, { status: 202 })
  return json(Array.isArray(body) ? replies : replies[0])
}

export const OPTIONS = preflight

// Pas de flux SSE ni de session : le client se contente des réponses JSON.
export async function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
