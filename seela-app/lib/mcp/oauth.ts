// OAuth 2.1 du serveur MCP (spécification MCP « Authorization » 2025-06-18) : Claude s'enregistre, la personne se
// connecte à everlease et autorise, Claude reçoit un jeton. Sans table : clients, codes et jetons sont signés (HMAC)
// avec un secret serveur ; chaque appel revérifie que la personne est toujours membre de l'équipe.
// Logique pure, le secret et l'horloge sont injectés : testable.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const ACCESS_TTL_S = 60 * 60 // 1 h
export const REFRESH_TTL_S = 30 * 24 * 60 * 60 // 30 jours
export const CODE_TTL_S = 5 * 60
export const REQUEST_TTL_S = 10 * 60
export const SCOPE = 'transmission'

type Kind = 'client' | 'request' | 'code' | 'access' | 'refresh'
type Signed = { k: Kind; exp?: number }

export type Client = { k: 'client'; r: string[]; n: string }
/** Demande d'autorisation en attente de connexion et de consentement (cookie). */
export type AuthRequest = { k: 'request'; c: string; n: string; r: string; ch: string; st: string | null; exp: number }
export type Code = { k: 'code'; u: string; c: string; r: string; ch: string; exp: number }
export type Grant = { k: 'access' | 'refresh'; u: string; c: string; exp: number; j: string }

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url')
const mac = (secret: string, payload: string) => createHmac('sha256', secret).update(`v1.${payload}`).digest('base64url')

export function sign(secret: string, value: Signed): string {
  if (!secret) throw new Error('Secret OAuth absent')
  const payload = b64(JSON.stringify(value))
  return `${payload}.${mac(secret, payload)}`
}

/** Valeur signée du bon type et non expirée, sinon null (signature fausse, autre type, expirée, illisible). */
export function verify<T extends Signed>(secret: string, token: unknown, kind: T['k'], nowS: number): T | null {
  if (!secret || typeof token !== 'string' || token.length > 4000) return null
  const [payload, sig, extra] = token.split('.')
  if (!payload || !sig || extra !== undefined) return null
  const expected = Buffer.from(mac(secret, payload))
  const got = Buffer.from(sig)
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString()) as T
    if (value.k !== kind) return null
    if (value.exp !== undefined && value.exp <= nowS) return null
    return value
  } catch {
    return null
  }
}

// ── Clients ─────────────────────────────────────────────────────────────

/**
 * Adresses de retour acceptées : celles de Claude (claude.ai, claude.com) et un port local (Claude Code, outils
 * de test). Toute autre est refusée : un tiers ne peut pas se faire passer pour Claude pour récupérer un code.
 */
export function redirectAllowed(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 300) return false
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return false
  }
  if (u.hash || u.username || u.password) return false
  if (u.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(u.hostname) && u.pathname === '/api/mcp/auth_callback') return true
  return u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)
}

/** Enregistrement dynamique (RFC 7591) : renvoie le client signé, ou le motif du refus. */
export function registerClient(secret: string, body: unknown): { ok: true; clientId: string; uris: string[]; name: string } | { ok: false; error: string; description: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris : []
  if (uris.length === 0 || uris.length > 5 || !uris.every(redirectAllowed)) {
    return { ok: false, error: 'invalid_redirect_uri', description: 'Adresse de retour non autorisée.' }
  }
  const method = b.token_endpoint_auth_method
  if (method !== undefined && method !== 'none') {
    return { ok: false, error: 'invalid_client_metadata', description: 'Client public seulement (token_endpoint_auth_method = none).' }
  }
  const name = (typeof b.client_name === 'string' ? b.client_name : 'Claude').replace(/[^\p{L}\p{N} .'()-]/gu, '').trim().slice(0, 60) || 'Claude'
  return { ok: true, clientId: sign(secret, { k: 'client', r: uris as string[], n: name } as Client), uris: uris as string[], name }
}

// ── Autorisation ────────────────────────────────────────────────────────

type Query = Record<string, string | undefined>

/**
 * Demande d'autorisation reçue de Claude. Une erreur sans adresse de retour fiable s'affiche à la personne
 * (`redirect: null`) ; sinon elle revient à Claude.
 */
export function checkAuthorize(secret: string, q: Query, nowS: number):
  | { ok: true; request: AuthRequest }
  | { ok: false; redirect: string | null; error: string; description: string } {
  const client = verify<Client>(secret, q.client_id, 'client', nowS)
  if (!client) return { ok: false, redirect: null, error: 'invalid_client', description: 'Client inconnu : reconnectez le connecteur depuis Claude.' }
  const r = q.redirect_uri ?? (client.r.length === 1 ? client.r[0] : undefined)
  if (!r || !client.r.includes(r)) return { ok: false, redirect: null, error: 'invalid_request', description: 'Adresse de retour inconnue pour ce client.' }
  const back = (error: string, description: string) => ({ ok: false as const, redirect: errorRedirect(r, error, q.state ?? null), error, description })
  if (q.response_type !== 'code') return back('unsupported_response_type', 'response_type doit valoir code.')
  if (q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge ?? '')) return back('invalid_request', 'PKCE S256 obligatoire.')
  if (q.state && q.state.length > 500) return back('invalid_request', 'state trop long.')
  return { ok: true, request: { k: 'request', c: q.client_id!, n: client.n, r, ch: q.code_challenge!, st: q.state ?? null, exp: nowS + REQUEST_TTL_S } }
}

export function errorRedirect(redirectUri: string, error: string, state: string | null): string {
  const u = new URL(redirectUri)
  u.searchParams.set('error', error)
  if (state) u.searchParams.set('state', state)
  return u.toString()
}

/** Consentement donné : code à usage court renvoyé à Claude. */
export function approve(secret: string, request: AuthRequest, userId: string, nowS: number): string {
  const code = sign(secret, { k: 'code', u: userId, c: request.c, r: request.r, ch: request.ch, exp: nowS + CODE_TTL_S } as Code)
  const u = new URL(request.r)
  u.searchParams.set('code', code)
  if (request.st) u.searchParams.set('state', request.st)
  return u.toString()
}

// ── Jetons ──────────────────────────────────────────────────────────────

export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

export type TokenResponse = { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }
export type TokenError = { error: string; error_description: string }

function grant(secret: string, userId: string, clientId: string, nowS: number): TokenResponse {
  const j = randomBytes(9).toString('base64url')
  return {
    access_token: sign(secret, { k: 'access', u: userId, c: clientId, exp: nowS + ACCESS_TTL_S, j } as Grant),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_S,
    refresh_token: sign(secret, { k: 'refresh', u: userId, c: clientId, exp: nowS + REFRESH_TTL_S, j } as Grant),
    scope: SCOPE,
  }
}

/**
 * Point d'échange (RFC 6749 §4.1.3 et §6, PKCE RFC 7636). `isMember` revérifie la personne au moment du jeton.
 */
export async function exchange(secret: string, form: Query, nowS: number, isMember: (userId: string) => Promise<boolean>):
  Promise<{ ok: true; body: TokenResponse } | { ok: false; status: number; body: TokenError }> {
  const fail = (error: string, description: string, status = 400) => ({ ok: false as const, status, body: { error, error_description: description } })
  if (form.grant_type === 'authorization_code') {
    const code = verify<Code>(secret, form.code, 'code', nowS)
    if (!code) return fail('invalid_grant', 'Code invalide ou expiré.')
    if (form.client_id && form.client_id !== code.c) return fail('invalid_grant', 'Code émis pour un autre client.')
    if (form.redirect_uri && form.redirect_uri !== code.r) return fail('invalid_grant', 'Adresse de retour différente.')
    if (!form.code_verifier || pkceChallenge(form.code_verifier) !== code.ch) return fail('invalid_grant', 'Vérificateur PKCE incorrect.')
    if (!(await isMember(code.u))) return fail('invalid_grant', 'Accès retiré.')
    return { ok: true, body: grant(secret, code.u, code.c, nowS) }
  }
  if (form.grant_type === 'refresh_token') {
    const rt = verify<Grant>(secret, form.refresh_token, 'refresh', nowS)
    if (!rt) return fail('invalid_grant', 'Jeton de rafraîchissement invalide ou expiré.')
    if (form.client_id && form.client_id !== rt.c) return fail('invalid_grant', 'Jeton émis pour un autre client.')
    if (!(await isMember(rt.u))) return fail('invalid_grant', 'Accès retiré.')
    return { ok: true, body: grant(secret, rt.u, rt.c, nowS) }
  }
  return fail('unsupported_grant_type', 'authorization_code ou refresh_token.')
}

/** Membre désigné par un jeton d'accès OAuth reçu en `Authorization: Bearer`, ou null. */
export function accessUser(secret: string, header: string | null, nowS: number): string | null {
  const m = header?.match(/^Bearer (\S+)$/)
  return m ? verify<Grant>(secret, m[1], 'access', nowS)?.u ?? null : null
}

// ── Métadonnées ─────────────────────────────────────────────────────────

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
  }
}

export function protectedResourceMetadata(origin: string) {
  return { resource: `${origin}/api/mcp`, authorization_servers: [origin], scopes_supported: [SCOPE], bearer_methods_supported: ['header'] }
}
