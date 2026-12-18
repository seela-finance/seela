import { test, expect } from '@playwright/test'
import {
  accessUser, approve, authServerMetadata, checkAuthorize, exchange, pkceChallenge, protectedResourceMetadata,
  redirectAllowed, registerClient, sign, verify, ACCESS_TTL_S, type AuthRequest,
} from '../../lib/mcp/oauth'
import { safeNext } from '../../lib/auth-redirect'

const SECRET = 'secret-de-test'
const NOW = 1_800_000_000
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'verificateur-pkce-de-test-suffisamment-long-0123456789'
const member = async (u: string) => u === 'u-louis'

function client() {
  const r = registerClient(SECRET, { redirect_uris: [CALLBACK], client_name: 'Claude', token_endpoint_auth_method: 'none' })
  if (!r.ok) throw new Error(r.description)
  return r.clientId
}

function authorize(clientId: string, extra: Record<string, string> = {}) {
  return checkAuthorize(SECRET, {
    client_id: clientId, redirect_uri: CALLBACK, response_type: 'code', code_challenge: pkceChallenge(VERIFIER),
    code_challenge_method: 'S256', state: 'etat-123', ...extra,
  }, NOW)
}

function codeFrom(url: string) {
  const u = new URL(url)
  expect(u.origin + u.pathname).toBe(CALLBACK)
  expect(u.searchParams.get('state')).toBe('etat-123')
  return u.searchParams.get('code')!
}

test('signature : bon type, non expiré, intact ; sinon rien', () => {
  const t = sign(SECRET, { k: 'code', exp: NOW + 10 })
  expect(verify(SECRET, t, 'code', NOW)).toMatchObject({ k: 'code' })
  expect(verify(SECRET, t, 'access', NOW)).toBeNull()
  expect(verify(SECRET, t, 'code', NOW + 10)).toBeNull()
  expect(verify('autre-secret', t, 'code', NOW)).toBeNull()
  const [p, s] = t.split('.')
  const forged = Buffer.from(JSON.stringify({ k: 'code', exp: NOW + 999 })).toString('base64url')
  expect(verify(SECRET, `${forged}.${s}`, 'code', NOW)).toBeNull()
  expect(verify(SECRET, `${p}.${s}.x`, 'code', NOW)).toBeNull()
  expect(verify('', t, 'code', NOW)).toBeNull()
  expect(() => sign('', { k: 'code' })).toThrow()
})

test('adresses de retour : Claude ou un port local, rien d’autre', () => {
  expect(redirectAllowed(CALLBACK)).toBe(true)
  expect(redirectAllowed('https://claude.com/api/mcp/auth_callback')).toBe(true)
  expect(redirectAllowed('http://localhost:33418/callback')).toBe(true)
  expect(redirectAllowed('http://127.0.0.1:5000/cb')).toBe(true)
  expect(redirectAllowed('https://evil.example/api/mcp/auth_callback')).toBe(false)
  expect(redirectAllowed('https://claude.ai.evil.example/api/mcp/auth_callback')).toBe(false)
  expect(redirectAllowed('https://claude.ai/autre')).toBe(false)
  expect(redirectAllowed('http://claude.ai/api/mcp/auth_callback')).toBe(false)
  expect(redirectAllowed('https://localhost/cb')).toBe(false)
  expect(redirectAllowed('javascript:alert(1)')).toBe(false)
  expect(redirectAllowed(42)).toBe(false)
})

test('enregistrement : client public avec adresses autorisées', () => {
  expect(registerClient(SECRET, { redirect_uris: ['https://evil.example/cb'] })).toMatchObject({ ok: false, error: 'invalid_redirect_uri' })
  expect(registerClient(SECRET, { redirect_uris: [] })).toMatchObject({ ok: false })
  expect(registerClient(SECRET, { redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post' })).toMatchObject({ ok: false })
  expect(registerClient(SECRET, { redirect_uris: [CALLBACK], client_name: '<b>Claude</b>' })).toMatchObject({ ok: true, name: 'bClaudeb' })
})

test('autorisation : client signé, adresse du client, code et PKCE S256 exigés', () => {
  const id = client()
  expect(authorize(id)).toMatchObject({ ok: true, request: { r: CALLBACK, st: 'etat-123', n: 'Claude' } })
  expect(authorize('client-invente')).toMatchObject({ ok: false, redirect: null, error: 'invalid_client' })
  expect(authorize(id, { redirect_uri: 'http://localhost:1/cb' })).toMatchObject({ ok: false, redirect: null })
  const noPkce = authorize(id, { code_challenge_method: 'plain' })
  expect(noPkce).toMatchObject({ ok: false, error: 'invalid_request' })
  expect(!noPkce.ok && noPkce.redirect).toContain('error=invalid_request')
  expect(authorize(id, { response_type: 'token' })).toMatchObject({ ok: false, error: 'unsupported_response_type' })
})

test('parcours complet : code, jeton, appel, rafraîchissement', async () => {
  const id = client()
  const a = authorize(id)
  if (!a.ok) throw new Error('autorisation refusée')
  const code = codeFrom(approve(SECRET, a.request, 'u-louis', NOW))

  const t = await exchange(SECRET, { grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: id, redirect_uri: CALLBACK }, NOW + 5, member)
  if (!t.ok) throw new Error(t.body.error_description)
  expect(t.body).toMatchObject({ token_type: 'Bearer', expires_in: ACCESS_TTL_S, scope: 'transmission' })
  expect(accessUser(SECRET, `Bearer ${t.body.access_token}`, NOW + 10)).toBe('u-louis')
  expect(accessUser(SECRET, `Bearer ${t.body.access_token}`, NOW + 5 + ACCESS_TTL_S)).toBeNull()
  // Un jeton de rafraîchissement ou un code ne servent pas d'accès
  expect(accessUser(SECRET, `Bearer ${t.body.refresh_token}`, NOW + 10)).toBeNull()
  expect(accessUser(SECRET, `Bearer ${code}`, NOW + 10)).toBeNull()

  const r = await exchange(SECRET, { grant_type: 'refresh_token', refresh_token: t.body.refresh_token }, NOW + 4000, member)
  expect(r.ok && accessUser(SECRET, `Bearer ${r.body.access_token}`, NOW + 4001)).toBe('u-louis')
})

test('échange refusé : PKCE faux, code expiré, autre client, membre retiré, type inconnu', async () => {
  const id = client()
  const a = authorize(id)
  if (!a.ok) throw new Error('autorisation refusée')
  const code = codeFrom(approve(SECRET, a.request, 'u-louis', NOW))
  const ex = (form: Record<string, string>, now = NOW + 5, isMember = member) => exchange(SECRET, { grant_type: 'authorization_code', code, code_verifier: VERIFIER, ...form }, now, isMember)
  expect(await ex({ code_verifier: 'mauvais' })).toMatchObject({ ok: false, body: { error: 'invalid_grant' } })
  expect(await ex({}, NOW + 301)).toMatchObject({ ok: false, body: { error: 'invalid_grant' } })
  expect(await ex({ client_id: client() + 'x' })).toMatchObject({ ok: false })
  expect(await ex({ redirect_uri: 'http://localhost:9/cb' })).toMatchObject({ ok: false })
  expect(await ex({}, NOW + 5, async () => false)).toMatchObject({ ok: false, body: { error_description: 'Accès retiré.' } })
  expect(await exchange(SECRET, { grant_type: 'password' }, NOW, member)).toMatchObject({ ok: false, body: { error: 'unsupported_grant_type' } })
  const ok = await ex({})
  if (!ok.ok) throw new Error('échange refusé')
  expect(await exchange(SECRET, { grant_type: 'refresh_token', refresh_token: ok.body.access_token }, NOW, member)).toMatchObject({ ok: false })
})

test('refus de la personne et demande en attente', () => {
  const id = client()
  const a = authorize(id)
  if (!a.ok) throw new Error('autorisation refusée')
  const pending = sign(SECRET, a.request)
  expect(verify<AuthRequest>(SECRET, pending, 'request', NOW + 60)?.r).toBe(CALLBACK)
  expect(verify<AuthRequest>(SECRET, pending, 'request', NOW + 601)).toBeNull()
})

test('métadonnées et retour après connexion', () => {
  expect(authServerMetadata('https://www.everlease.fr')).toMatchObject({
    issuer: 'https://www.everlease.fr', token_endpoint: 'https://www.everlease.fr/api/oauth/token', code_challenge_methods_supported: ['S256'],
  })
  expect(protectedResourceMetadata('https://www.everlease.fr')).toMatchObject({ resource: 'https://www.everlease.fr/api/mcp', authorization_servers: ['https://www.everlease.fr'] })
  expect(safeNext('/admin/connecteur-claude')).toBe('/admin/connecteur-claude')
  expect(safeNext('/admin/equipe')).toBeNull()
})
