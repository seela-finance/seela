// « Mon profil » (cadrage plateforme, lot 3) : progression de la société vers une offre, sans note ni score.
// Sans dépendance serveur : testable.
import { MINUTES_PER_PIECE, piecesToDo, type ChecklistRow } from '@/lib/pieces'

/** Types de financeur qu'on peut citer au client : jamais un nom. */
export const FINANCEUR_TYPES = ['banque', 'loueur_specialise', 'loueur_independant'] as const
export type FinanceurType = (typeof FINANCEUR_TYPES)[number]
export const FINANCEUR_TYPE_LABEL: Record<FinanceurType, string> = {
  banque: 'Banque',
  loueur_specialise: 'Loueur spécialisé',
  loueur_independant: 'Loueur indépendant',
}
export const isFinanceurType = (v: unknown): v is FinanceurType => typeof v === 'string' && (FINANCEUR_TYPES as readonly string[]).includes(v)

export const PROFILE_STEPS = ['Profil à compléter', 'Profil complet', 'Analysé par notre équipe', 'Critères des financeurs'] as const

/** Ce que l'équipe publie sur la société (companies.profile_reviewed_at, profile_criteria). */
export type ProfileReview = { profile_reviewed_at: string | null; profile_criteria: string[] | null }

export type ProfileState = {
  /** Étape en cours, de 1 à 4. */
  step: 1 | 2 | 3 | 4
  done: number
  total: number
  toDo: ChecklistRow[]
  /** Pièces en plus encore à déposer (ou refusées, périmées) : elles aident à obtenir un accord. */
  bonus: ChecklistRow[]
  minutes: number
  criteria: string[]
}

/**
 * Étape 1 tant qu'une pièce nécessaire manque, est refusée, périmée ou en vérification ; 2 quand tout est validé ;
 * 3 quand l'équipe a publié son analyse ; 4 quand elle cite des types de financeur. Une pièce qui périme ramène à 1.
 */
export function profileState(all: ChecklistRow[], review: ProfileReview | null): ProfileState {
  // Seules les pièces nécessaires comptent ; les pièces en plus ne retiennent jamais le profil
  const rows = all.filter(r => r.tier === 'requis')
  const done = rows.filter(r => r.status === 'validee' || r.status === 'dispensee').length
  const toDo = piecesToDo(rows)
  const bonus = piecesToDo(all.filter(r => r.tier === 'bonus'))
  const criteria = (review?.profile_criteria ?? []).filter(isFinanceurType).map(t => FINANCEUR_TYPE_LABEL[t])
  const complete = rows.length > 0 && done === rows.length
  const step = !complete ? 1 : !review?.profile_reviewed_at ? 2 : criteria.length ? 4 : 3
  return { step, done, total: rows.length, toDo, bonus, minutes: toDo.length * MINUTES_PER_PIECE, criteria }
}

/** Activité de la société, renseignée par l'équipe après l'appel et corrigée par le client. */
export type CompanyActivity = { description: string | null; headcount: number | null; main_clients: string | null; seasonality: string | null }

export class ActivityError extends Error {}

const text = (form: FormData, name: string, max: number) => {
  const v = String(form.get(name) ?? '').trim().slice(0, max)
  return v || null
}

/** Lecture du formulaire « Activité » (client ou équipe). */
export function parseActivity(form: FormData): CompanyActivity {
  const rawHeadcount = String(form.get('headcount') ?? '').trim()
  let headcount: number | null = null
  if (rawHeadcount) {
    headcount = Number(rawHeadcount)
    if (!Number.isInteger(headcount) || headcount < 0 || headcount > 100000) throw new ActivityError('Effectif : un nombre entier de salariés.')
  }
  return {
    description: text(form, 'description', 600),
    headcount,
    main_clients: text(form, 'main_clients', 300),
    seasonality: text(form, 'seasonality', 300),
  }
}

/** Types cochés par l'équipe pour l'étape 4. */
export function parseCriteria(form: FormData): FinanceurType[] {
  return [...new Set(form.getAll('criteria').map(String))].filter(isFinanceurType)
}
