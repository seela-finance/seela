import { test, expect } from '@playwright/test'
import { ArgError, dossierRange, handleRpc, matchLeaser, memberForBearer, str, type Tool } from '../../lib/mcp/protocol'

const SERVER = { name: 'everlease', version: '1.0.0', instructions: 'consignes' }
const calls: Record<string, unknown>[] = []
const TOOLS: Tool<{ who: string }>[] = [
  { name: 'lire', description: 'lecture', writes: false, inputSchema: { type: 'object', properties: {} }, run: async ctx => ({ text: `bonjour ${ctx.who}` }) },
  { name: 'ecrire', description: 'écriture', writes: true, inputSchema: { type: 'object', properties: { x: { type: 'string' } } }, run: async (_c, a) => { calls.push(a); return { text: 'ok' } } },
  { name: 'casse', description: 'erreur', writes: true, inputSchema: { type: 'object', properties: {} }, run: async () => { throw new ArgError('Paramètre manquant.') } },
]
const rpc = (msg: unknown) => handleRpc(msg, TOOLS, { who: 'Louis' }, SERVER)

test('MCP : initialize négocie la version, annonce les outils et les consignes', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })
  expect(r).toMatchObject({ id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'everlease' }, instructions: 'consignes' } })
  const unknown = await rpc({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })
  expect((unknown?.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18')
})

test('MCP : notifications sans réponse, ping, méthode inconnue, requête invalide', async () => {
  expect(await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
  expect(await rpc({ jsonrpc: '2.0', id: 'p', method: 'ping' })).toEqual({ jsonrpc: '2.0', id: 'p', result: {} })
  expect((await rpc({ jsonrpc: '2.0', id: 3, method: 'resources/list' }))?.error?.code).toBe(-32601)
  expect((await rpc({ id: 4, method: 'ping' }))?.error?.code).toBe(-32600)
  expect((await rpc('n’importe quoi'))).toBeNull()
})

test('MCP : tools/list marque les outils qui écrivent', async () => {
  const r = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/list' })
  const tools = (r?.result as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }).tools
  expect(tools.map(t => [t.name, t.annotations.readOnlyHint])).toEqual([['lire', true], ['ecrire', false], ['casse', false]])
})

test('MCP : tools/call passe le contexte et les arguments ; une erreur d’outil revient au modèle', async () => {
  expect(await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'lire' } }))
    .toEqual({ jsonrpc: '2.0', id: 6, result: { content: [{ type: 'text', text: 'bonjour Louis' }], isError: false } })
  await rpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'ecrire', arguments: { x: 'a' } } })
  expect(calls).toEqual([{ x: 'a' }])
  const err = await rpc({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'casse' } })
  expect(err?.result).toEqual({ content: [{ type: 'text', text: 'Paramètre manquant.' }], isError: true })
  expect((await rpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'absent' } }))?.error?.code).toBe(-32602)
})

test('références de dossier : C-XXXX-XXXX, sans préfixe, compacte, uuid ; le reste est refusé', () => {
  const range = { from: '01aad4d4-0000-0000-0000-000000000000', to: '01aad4d4-ffff-ffff-ffff-ffffffffffff' }
  expect(dossierRange('C-01AA-D4D4')).toEqual(range)
  expect(dossierRange('01aa-d4d4')).toEqual(range)
  expect(dossierRange(' 01AAD4D4 ')).toEqual(range)
  const id = '01aad4d4-1234-4abc-8def-0123456789ab'
  expect(dossierRange(id.toUpperCase())).toEqual({ from: id, to: id })
  expect(dossierRange('C-01AA')).toBeNull()
  expect(dossierRange('B BODY SPORT')).toBeNull()
  expect(dossierRange("01aad4d4' or 1=1")).toBeNull()
})

test('financeur : nom exact, casse et accents ignorés, préfixe unique, id ; sinon rien', () => {
  const leasers = [{ id: 'a', name: 'Corhofi' }, { id: 'b', name: 'Grenke' }, { id: 'c', name: 'Crédit Agricole Leasing' }, { id: 'd', name: 'Crédit Mutuel' }]
  expect(matchLeaser('corhofi', leasers)?.id).toBe('a')
  expect(matchLeaser('GRENKE ', leasers)?.id).toBe('b')
  expect(matchLeaser('credit agricole', leasers)?.id).toBe('c')
  expect(matchLeaser('Crédit', leasers)).toBeNull()
  expect(matchLeaser('b', leasers)?.id).toBe('b')
  expect(matchLeaser('Leasecom', leasers)).toBeNull()
  expect(matchLeaser('', leasers)).toBeNull()
})

test('arguments : texte requis, coupé, typé', () => {
  expect(str({ a: '  x ' }, 'a')).toBe('x')
  expect(str({ a: 'abcdef' }, 'a', { max: 3 })).toBe('abc')
  expect(str({}, 'a')).toBe('')
  expect(() => str({}, 'a', { required: true })).toThrow(ArgError)
  expect(() => str({ a: 3 }, 'a')).toThrow(ArgError)
})

test('jetons par personne : le bon membre, rien sans jeton, sans entrée ou avec un jeton trop court', async () => {
  const { createHash } = await import('node:crypto')
  const sha = (s: string) => createHash('sha256').update(s).digest('hex')
  const eq = (a: string, b: string) => a === b
  const louis = 'jeton-de-louis-assez-long-123456', sumer = 'jeton-de-sumer-assez-long-654321'
  const keys = `u-louis:${sha(louis)}, u-sumer:${sha(sumer).toUpperCase()}`
  expect(memberForBearer(`Bearer ${louis}`, keys, sha, eq)).toBe('u-louis')
  expect(memberForBearer(`Bearer ${sumer}`, keys, sha, eq)).toBe('u-sumer')
  expect(memberForBearer('Bearer jeton-inconnu-mais-assez-long-0000', keys, sha, eq)).toBeNull()
  expect(memberForBearer(`bearer ${louis}`, keys, sha, eq)).toBeNull()
  expect(memberForBearer('Bearer court', `u:${sha('court')}`, sha, eq)).toBeNull()
  expect(memberForBearer(`Bearer ${louis}`, undefined, sha, eq)).toBeNull()
  expect(memberForBearer(null, keys, sha, eq)).toBeNull()
})
