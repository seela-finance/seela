import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import type { Admin } from '@/lib/admin'
import { can, isAdminRole, type AdminRole } from '@/lib/admin-roles'
import { handleRpc, memberForBearer, type RpcResponse } from '@/lib/mcp/protocol'
import { MCP_INSTRUCTIONS, TRANSMISSION_TOOLS } from '@/lib/mcp/transmission-tools'
import { createAdminClient, isServiceRoleConfigured, SERVICE_ROLE_MISSING_MESSAGE } from '@/lib/supabase/admin'
import type { OpsCtx } from '@/lib/transmission-ops'

// Serveur MCP everlease (transport HTTP, réponses JSON, sans session) : transmission des dossiers aux financeurs
// depuis Claude. Un jeton par membre de l'équipe (EVERLEASE_MCP_KEYS : user_id et empreinte du jeton) ; les actions
// sont faites et journalisées au nom de ce membre, qui doit avoir le droit « décider des dossiers ».
// Voir docs/mcp-transmission.md.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const SERVER = { name: 'everlease', version: '1.0.0', instructions: MCP_INSTRUCTIONS }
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

export async function POST(req: Request) {
  const keys = process.env.EVERLEASE_MCP_KEYS
  if (!keys) return json({ error: 'EVERLEASE_MCP_KEYS non configurée' }, 503)
  const userId = memberForBearer(req.headers.get('authorization'), keys, sha256Hex, equal)
  if (!userId) return json({ error: 'Non autorisé' }, 401)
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
  const replies = (await Promise.all(messages.map(m => handleRpc(m, TRANSMISSION_TOOLS, ctx, SERVER)))).filter((r): r is RpcResponse => r !== null)
  // Notifications seules (ex. notifications/initialized) : accusé sans corps
  if (replies.length === 0) return new Response(null, { status: 202 })
  return json(Array.isArray(body) ? replies : replies[0])
}

// Pas de flux SSE ni de session : le client se contente des réponses JSON.
export async function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
