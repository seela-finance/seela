// Lecture d'une pièce par Claude à son dépôt (cadrage plateforme, lot 3) : bonne pièce, bonne société, bonne
// période. Indicative : elle n'accepte ni ne refuse rien, l'équipe tranche. Sans dépendance serveur : testable.
import type { Tool } from '@anthropic-ai/sdk/resources/messages'
import { PIECE_INFO, type PieceCheck, type PieceKind } from '@/lib/pieces'

export const READING_TOOL_NAME = 'enregistrer_lecture'

export const READING_TOOL: Tool = {
  name: READING_TOOL_NAME,
  description: 'Enregistre la lecture de la pièce déposée.',
  input_schema: {
    type: 'object',
    properties: {
      detected_kind: { type: ['string', 'null'], description: 'kbis, statuts, liasse, situation, previsionnel, releves, identite, rib, ou autre' },
      company_name: { type: ['string', 'null'] },
      siren: { type: ['string', 'null'], description: 'SIREN à 9 chiffres lu sur la pièce' },
      document_date: { type: ['string', 'null'], description: 'Date de la pièce, AAAA-MM-JJ (date de l’extrait Kbis, date d’arrêté)' },
      period_end: { type: ['string', 'null'], description: 'Fin de la période couverte, AAAA-MM-JJ (clôture de l’exercice, dernier jour du dernier relevé)' },
      months_covered: { type: 'array', items: { type: 'string' }, description: 'Relevés : mois couverts, AAAA-MM' },
      revenue: { type: ['number', 'null'], description: 'Chiffre d’affaires HT en euros (liasse, situation)' },
      net_result: { type: ['number', 'null'], description: 'Résultat net en euros (liasse, situation)' },
      summary: { type: 'string', description: 'Ce qu’est la pièce, en une ligne courte' },
      issues: { type: 'array', items: { type: 'string' }, description: 'Problèmes, en phrases courtes adressées au client (vouvoiement). Vide si tout va bien.' },
    },
    required: ['detected_kind', 'summary', 'issues'],
  },
}

export type ReadingExpectation = { kind: PieceKind; year: number | null; companyName: string | null; siren: string | null; today: string }

export function readingPrompt(e: ReadingExpectation): string {
  const info = PIECE_INFO[e.kind]
  const expected = e.year ? `${info.label} de l’exercice ${e.year}` : info.label
  return `Tu relis une pièce déposée par une entreprise pour son dossier de financement.

Pièce attendue : ${expected} (${info.hint}).
Société attendue : ${e.companyName ?? 'inconnue'}${e.siren ? `, SIREN ${e.siren}` : ''}.
Date du jour : ${e.today}.

Vérifie trois choses :
1. Est-ce bien la pièce attendue ?
2. Est-elle au nom de la société attendue ?
3. La période ou la date convient-elle ? Kbis : moins de 3 mois. Relevés : les trois derniers mois complets, sans mois manquant. Situation intermédiaire : moins de 6 mois. Liasse : l’exercice attendu.

Signale dans "issues" seulement ce qui empêche d'utiliser la pièce, en phrases courtes adressées au client (ex. « Ce fichier ressemble à la liasse 2023. Déposez celle de 2024. », « Il manque le relevé d’octobre. »). Si tu ne peux pas lire le document, dis-le. N'invente aucune valeur : null si absente.

Enregistre la lecture avec l'outil ${READING_TOOL_NAME}.`
}

type RawReading = {
  detected_kind?: unknown; company_name?: unknown; siren?: unknown; document_date?: unknown; period_end?: unknown
  revenue?: unknown; net_result?: unknown; summary?: unknown; issues?: unknown
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const isoDate = (v: unknown) => { const s = str(v); return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null }
const digits = (v: unknown) => (str(v) ?? '').replace(/\D/g, '')

/** Ce qu'on enregistre : la lecture, et la date de la pièce qui sert à sa péremption. */
export type PieceReading = { check: PieceCheck; periodEnd: string | null }

/** Transforme la réponse du modèle en lecture enregistrable ; compare SIREN et nature à ce qui était attendu. */
export function toPieceReading(raw: unknown, e: ReadingExpectation): PieceReading {
  const r = (raw && typeof raw === 'object' ? raw : {}) as RawReading
  const detected = str(r.detected_kind)
  const siren = digits(r.siren).slice(0, 9)
  const expectedSiren = digits(e.siren)
  const issues = Array.isArray(r.issues) ? r.issues.map(str).filter((s): s is string => !!s).slice(0, 3) : []
  const periodEnd = isoDate(r.period_end) ?? (e.kind === 'kbis' ? isoDate(r.document_date) : null) ?? isoDate(r.document_date)
  const kindOk = detected ? detected === e.kind : null
  const companyOk = siren && expectedSiren ? siren === expectedSiren : null
  const periodOk = e.year && periodEnd ? Number(periodEnd.slice(0, 4)) === e.year : issues.length ? null : true
  return {
    check: {
      kind_ok: kindOk,
      company_ok: companyOk,
      period_ok: periodOk,
      summary: str(r.summary),
      issues,
      suggested_note: issues.length ? issues.join(' ') : null,
      revenue: num(r.revenue),
      net_result: num(r.net_result),
    },
    // Une liasse d'un autre exercice garde l'exercice attendu : elle reste sur sa ligne, avec le problème affiché
    periodEnd: e.year && periodOk === false ? null : periodEnd,
  }
}
