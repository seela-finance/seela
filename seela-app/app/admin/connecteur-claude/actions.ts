'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { logAdminEvent, requireCapability } from '@/lib/admin'
import { approve, errorRedirect, verify, type AuthRequest } from '@/lib/mcp/oauth'
import { nowS, oauthSecret, REQUEST_COOKIE } from '@/lib/mcp/oauth-server'

// Consentement au connecteur Claude : le membre autorise (code renvoyé à Claude) ou refuse.

async function pending(): Promise<AuthRequest | null> {
  const jar = await cookies()
  const request = verify<AuthRequest>(oauthSecret(), jar.get(REQUEST_COOKIE)?.value, 'request', nowS())
  jar.delete(REQUEST_COOKIE)
  return request
}

export async function authorizeClaudeAction(): Promise<void> {
  const admin = await requireCapability('decide_requests')
  const request = await pending()
  if (!request) redirect('/admin/connecteur-claude?expire=1')
  await logAdminEvent(admin, { action: `Connecteur Claude autorisé (${request.n})` })
  redirect(approve(oauthSecret(), request, admin.userId, nowS()))
}

export async function denyClaudeAction(): Promise<void> {
  await requireCapability('decide_requests')
  const request = await pending()
  if (!request) redirect('/admin/a-suivre')
  redirect(errorRedirect(request.r, 'access_denied', request.st))
}
