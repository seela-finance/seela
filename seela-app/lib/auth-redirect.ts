// Retour du lien de confirmation d'email (Supabase Auth) : où revenir, où envoyer ensuite, quoi afficher en cas d'échec.
// Sans dépendance serveur : testable.

/**
 * Page de retour du lien de confirmation, sur le site d'où l'on s'inscrit (prod, preview ou local).
 * Sans elle, Supabase renvoie vers l'« adresse du site » réglée dans le projet, qui peut être périmée.
 * L'adresse doit figurer dans les Redirect URLs du projet Supabase.
 */
export function authCallbackUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/auth/callback`
}

/** Après confirmation : l'onboarding tant qu'il n'est pas terminé, sinon le tableau de bord. */
export function afterConfirmPath(onboardingCompleted: boolean | null | undefined): string {
  return onboardingCompleted ? '/app/dashboard' : '/app/onboarding'
}

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  // Lien expiré, déjà utilisé, ou ouvert dans un autre navigateur que celui de l'inscription
  auth_callback_error:
    'Ce lien a expiré ou a été ouvert dans un autre navigateur. Si votre email est déjà confirmé, connectez-vous ci-dessous ou demandez un nouveau lien de connexion ; sinon, inscrivez-vous de nouveau.',
  // Connexion Google annulée ou refusée
  oauth_error:
    'La connexion avec Google n’a pas abouti. Réessayez, ou connectez-vous avec votre email.',
}

export function authErrorMessage(code: string | null | undefined): string | null {
  return code ? AUTH_ERROR_MESSAGES[code] ?? null : null
}

/**
 * Retour après connexion (lien d'invitation d'un partenaire) : seulement un chemin interne connu,
 * jamais une adresse externe (`//site`, `/\site`, `https://…`) qui ferait de /auth une redirection ouverte.
 */
/** Consentement du connecteur Claude (OAuth du serveur MCP) : on y revient après connexion. */
export const CLAUDE_CONNECTOR_PATH = '/admin/connecteur-claude'

export function safeNext(next: string | null | undefined): string | null {
  if (next === NEW_PASSWORD_PATH || next === CLAUDE_CONNECTOR_PATH) return next
  if (!next || next.length > 300) return null
  if (!/^\/(invitation|app)\/[A-Za-z0-9_\-/]+$/.test(next) || next.includes('//')) return null
  return next
}

/** Par où l'on revient sur /auth/callback, quand ce n'est pas un email de confirmation d'inscription. */
export type AuthVia = 'lien' | 'google'

/**
 * Retour sur /auth/callback (confirmation d'inscription, lien de connexion, Google), puis `next`
 * (sinon : onboarding ou tableau de bord).
 */
export function authCallbackUrlWithNext(origin: string, next: string | null, via?: AuthVia): string {
  const params = new URLSearchParams()
  if (via) params.set('via', via)
  const safe = safeNext(next)
  if (safe) params.set('next', safe)
  const query = params.toString()
  return query ? `${authCallbackUrl(origin)}?${query}` : authCallbackUrl(origin)
}

/**
 * Lien reçu par email avec `token_hash` (modèle d'email Supabase réglé sur
 * `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=magiclink`) : il s'ouvre dans n'importe quel
 * navigateur, contrairement au lien par défaut (`code`), lié au navigateur de la demande.
 */
const EMAIL_OTP_TYPES = ['email', 'magiclink', 'signup', 'invite', 'recovery', 'email_change'] as const
export type EmailLinkType = (typeof EMAIL_OTP_TYPES)[number]

export function emailLinkType(type: string | null | undefined): EmailLinkType | null {
  return (EMAIL_OTP_TYPES as readonly string[]).includes(type ?? '') ? (type as EmailLinkType) : null
}

/** Erreurs de Supabase Auth traduites pour le client ; le reste passe tel quel. */
export function authErrorText(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('provider is not enabled') || m.includes('unsupported provider'))
    return 'La connexion avec Google n’est pas encore disponible. Connectez-vous avec votre email.'
  if (m.includes('rate limit') || m.includes('only request this after'))
    return 'Un lien vient déjà d’être envoyé. Patientez une minute avant d’en demander un autre.'
  if (m.includes('invalid login credentials'))
    return 'Email ou mot de passe incorrect. Vous pouvez aussi recevoir un lien de connexion par email.'
  if (m.includes('email not confirmed'))
    return 'Votre email n’est pas encore confirmé. Ouvrez le lien reçu à l’inscription, ou demandez un lien de connexion.'
  return message
}

// Mot de passe oublié : l'email de Supabase ouvre la session via /auth/callback, puis la page de nouveau mot de passe.
export const FORGOT_PASSWORD_PATH = '/auth/mot-de-passe-oublie'
export const NEW_PASSWORD_PATH = '/auth/nouveau-mot-de-passe'
export const RESET_LINK_ERROR = 'reset_link_error'

/** Lien de l'email de réinitialisation : session ouverte par /auth/callback, puis choix du nouveau mot de passe. */
export function passwordResetRedirectUrl(origin: string): string {
  return `${authCallbackUrl(origin)}?next=${encodeURIComponent(NEW_PASSWORD_PATH)}`
}

/** Lien de réinitialisation expiré, déjà utilisé ou ouvert dans un autre navigateur. */
export const RESET_LINK_ERROR_MESSAGE =
  'Ce lien a expiré, a déjà servi ou a été ouvert dans un autre navigateur que celui de la demande. Demandez un nouveau lien ci-dessous, puis ouvrez-le dans ce navigateur.'

/** Où renvoyer un retour sur /auth/callback qui n'a pas pu ouvrir de session. */
export function callbackErrorPath(next: string | null, via?: string | null): string {
  if (next === NEW_PASSWORD_PATH) return `${FORGOT_PASSWORD_PATH}?error=${RESET_LINK_ERROR}`
  if (via === 'google') return '/auth?error=oauth_error'
  return '/auth?error=auth_callback_error'
}
