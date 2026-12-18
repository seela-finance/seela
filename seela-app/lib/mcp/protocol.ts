// Serveur MCP minimal (transport HTTP « streamable », réponses JSON, sans session) : initialize, ping, tools/list,
// tools/call. Logique pure : les outils sont injectés, ce qui la rend testable sans base ni réseau.
// Spécification : https://modelcontextprotocol.io/specification/2025-06-18

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const

export type JsonSchema = { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean }

export type ToolResult = { text: string; isError?: boolean }

export type Tool<C> = {
  name: string
  description: string
  inputSchema: JsonSchema
  /** Outil qui écrit (journal admin, lien, statut) : annoncé comme tel au client. */
  writes: boolean
  run: (ctx: C, args: Record<string, unknown>) => Promise<ToolResult>
}

type RpcRequest = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown }
export type RpcResponse = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

const ok = (id: RpcResponse['id'], result: unknown): RpcResponse => ({ jsonrpc: '2.0', id, result })
const fail = (id: RpcResponse['id'], code: number, message: string): RpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } })

const idOf = (v: unknown): RpcResponse['id'] => (typeof v === 'string' || typeof v === 'number' ? v : null)

/** Une requête JSON-RPC → sa réponse, ou null pour une notification (pas d'id). */
export async function handleRpc<C>(
  msg: unknown, tools: Tool<C>[], ctx: C, server: { name: string; version: string; instructions?: string },
): Promise<RpcResponse | null> {
  const m = (msg && typeof msg === 'object' ? msg : {}) as RpcRequest
  const isNotification = !('id' in m)
  const id = idOf(m.id)
  if (m.jsonrpc !== '2.0' || typeof m.method !== 'string') return isNotification ? null : fail(id, -32600, 'Requête invalide')
  if (isNotification) return null
  const params = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>

  switch (m.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      const version = (PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : PROTOCOL_VERSIONS[0]
      return ok(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: server.name, version: server.version },
        ...(server.instructions ? { instructions: server.instructions } : {}),
      })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, {
        tools: tools.map(t => ({
          name: t.name, description: t.description, inputSchema: t.inputSchema,
          annotations: { readOnlyHint: !t.writes, destructiveHint: false, openWorldHint: false },
        })),
      })
    case 'tools/call': {
      const tool = tools.find(t => t.name === params.name)
      if (!tool) return fail(id, -32602, `Outil inconnu : ${String(params.name)}`)
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>
      try {
        const r = await tool.run(ctx, args)
        return ok(id, { content: [{ type: 'text', text: r.text }], isError: Boolean(r.isError) })
      } catch (err) {
        // Une erreur d'outil se rend au modèle (isError), pas comme erreur de protocole
        return ok(id, { content: [{ type: 'text', text: err instanceof Error ? err.message : 'Erreur inattendue.' }], isError: true })
      }
    }
    default:
      return fail(id, -32601, `Méthode inconnue : ${m.method}`)
  }
}

// ── Lecture des arguments ──────────────────────────────────────────────

export class ArgError extends Error {}

export function str(args: Record<string, unknown>, key: string, opts: { required?: boolean; max?: number } = {}): string {
  const v = args[key]
  if (v == null || v === '') {
    if (opts.required) throw new ArgError(`Paramètre « ${key} » manquant.`)
    return ''
  }
  if (typeof v !== 'string') throw new ArgError(`Paramètre « ${key} » : texte attendu.`)
  return opts.max ? v.trim().slice(0, opts.max) : v.trim()
}

/**
 * Référence de dossier saisie par l'équipe → bornes d'uuid à chercher : uuid complet, « C-01AA-D4D4 », « 01AA-D4D4 »
 * ou « 01aad4d4 ». null si ce n'est pas une référence.
 */
export function dossierRange(input: string): { from: string; to: string } | null {
  const s = input.trim().toLowerCase()
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) return { from: s, to: s }
  const hex = s.replace(/^c-/, '').replace(/-/g, '')
  if (!/^[0-9a-f]{8}$/.test(hex)) return null
  return { from: `${hex}-0000-0000-0000-000000000000`, to: `${hex}-ffff-ffff-ffff-ffffffffffff` }
}

/** Nom de financeur saisi → financeur, sans tenir compte de la casse ni des accents. */
export function matchLeaser<T extends { id: string; name: string }>(input: string, leasers: T[]): T | null {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const q = norm(input)
  if (!q) return null
  return leasers.find(l => l.id === input.trim()) ?? leasers.find(l => norm(l.name) === q)
    ?? (leasers.filter(l => norm(l.name).startsWith(q)).length === 1 ? leasers.find(l => norm(l.name).startsWith(q))! : null)
}

// ── Jetons par personne ────────────────────────────────────────────────

/**
 * `EVERLEASE_MCP_KEYS` : « <user_id>:<sha256 hex du jeton> » séparés par des virgules, un par membre de l'équipe.
 * Vercel ne garde que l'empreinte ; chacun garde son jeton. Renvoie le membre dont le jeton correspond, sinon null.
 */
export function memberForBearer(header: string | null, keys: string | undefined, sha256Hex: (s: string) => string,
  equal: (a: string, b: string) => boolean): string | null {
  const m = header?.match(/^Bearer (\S{24,})$/)
  if (!m || !keys) return null
  const digest = sha256Hex(m[1])
  let found: string | null = null
  // Toutes les entrées sont comparées, à temps constant, pour ne rien laisser deviner par la durée
  for (const entry of keys.split(',')) {
    const [userId, hash] = entry.trim().split(':')
    if (userId && hash && hash.length === digest.length && equal(hash.toLowerCase(), digest) && !found) found = userId
  }
  return found
}
