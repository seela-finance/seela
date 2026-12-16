/**
 * Mode démo (demo.everlease.fr) : le code de la prod sur la base du staging, pour les démos commerciales
 * et les essais de bout en bout. Activé par DEMO_MODE=1 sur le projet Vercel de démo, jamais en prod.
 *
 * - Tous les emails, y compris ceux de l'équipe, partent vers une seule boîte (DEMO_EMAIL) ; sans elle, aucun envoi.
 * - Les tâches planifiées ne tournent pas (proxy.ts).
 * - Un bandeau signale la démo sur toutes les pages, et le site n'est pas indexé.
 * - Les intégrations (HubSpot, Slack, Lemlist, boîte mail, Pappers) restent coupées en ne posant pas leurs clés.
 */
export const DEMO_MODE = process.env.DEMO_MODE === '1'

/** Boîte qui reçoit tous les emails de la démo. */
export const DEMO_EMAIL = (process.env.DEMO_EMAIL ?? '').trim() || null

/** Destinataire et sujet d'un email envoyé en démo : la boîte démo, avec le vrai destinataire dans le sujet. */
export function demoRouting(to: string | string[], subject: string, inbox: string | null): { to: string | null; subject: string } {
  const real = Array.isArray(to) ? to.join(', ') : to
  return { to: inbox, subject: `[Démo · ${real}] ${subject}`.replace(/[\r\n]+/g, ' ') }
}
