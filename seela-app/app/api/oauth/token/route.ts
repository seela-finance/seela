import { can, isAdminRole } from '@/lib/admin-roles'
import { exchange } from '@/lib/mcp/oauth'
import { nowS, oauthJson, oauthSecret, preflight } from '@/lib/mcp/oauth-server'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'

// Échange du code (PKCE) puis rafraîchissement. La personne doit être encore membre avec le droit de décider.
export const dynamic = 'force-dynamic'
export const OPTIONS = preflight

export async function POST(req: Request) {
  const secret = oauthSecret()
  if (!secret || !isServiceRoleConfigured()) return oauthJson({ error: 'server_error', error_description: 'Configuration serveur incomplète.' }, 503)
  let form: Record<string, string>
  try {
    const type = req.headers.get('content-type') ?? ''
    form = type.includes('application/json')
      ? Object.fromEntries(Object.entries(await req.json() as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
      : Object.fromEntries(new URLSearchParams(await req.text()))
  } catch {
    return oauthJson({ error: 'invalid_request', error_description: 'Requête illisible.' }, 400)
  }
  const db = createAdminClient()
  const isMember = async (userId: string) => {
    const { data } = await db.from('admins').select('*').eq('user_id', userId).maybeSingle()
    if (!data) return false
    return can(data.role == null ? 'admin' : isAdminRole(data.role) ? data.role : 'commercial', 'decide_requests')
  }
  const r = await exchange(secret, form, nowS(), isMember)
  return r.ok ? oauthJson(r.body) : oauthJson(r.body, r.status)
}
