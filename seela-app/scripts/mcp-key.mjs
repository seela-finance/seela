// Jeton MCP pour un membre de l'équipe : `node scripts/mcp-key.mjs <user_id>`.
// Affiche le jeton (à transmettre à la personne par le gestionnaire de mots de passe, jamais par chat ou email)
// et l'entrée « user_id:empreinte » à ajouter à EVERLEASE_MCP_KEYS dans Vercel (entrées séparées par des virgules).
import { createHash, randomBytes } from 'node:crypto'

const userId = process.argv[2]
if (!/^[0-9a-f-]{36}$/i.test(userId ?? '')) {
  console.error('Usage : node scripts/mcp-key.mjs <user_id du membre dans admins>')
  process.exit(1)
}
const token = randomBytes(32).toString('base64url')
console.log(`Jeton (pour la personne seulement) : ${token}`)
console.log(`Entrée EVERLEASE_MCP_KEYS : ${userId}:${createHash('sha256').update(token).digest('hex')}`)
