import { NextResponse } from 'next/server'
import { checkAuthorize, REQUEST_TTL_S, sign } from '@/lib/mcp/oauth'
import { nowS, oauthSecret, REQUEST_COOKIE } from '@/lib/mcp/oauth-server'

// Début de l'autorisation : la demande de Claude est vérifiée puis gardée dans un cookie signé, et la personne
// passe sur la page de consentement de l'admin (connexion everlease d'abord si besoin).
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const secret = oauthSecret()
  const url = new URL(req.url)
  if (!secret) return new NextResponse('Configuration serveur incomplète.', { status: 503 })
  const check = checkAuthorize(secret, Object.fromEntries(url.searchParams), nowS())
  if (!check.ok) {
    if (check.redirect) return NextResponse.redirect(check.redirect, 302)
    return new NextResponse(`Connexion impossible : ${check.description}`, { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  const res = NextResponse.redirect(new URL('/admin/connecteur-claude', url.origin), 302)
  res.cookies.set(REQUEST_COOKIE, sign(secret, check.request), {
    httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: REQUEST_TTL_S,
  })
  return res
}
