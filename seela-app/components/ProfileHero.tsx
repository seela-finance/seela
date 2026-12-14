import { PROFILE_STEPS, type ProfileState } from '@/lib/profile'

const ARC = 251.4

/** Jauge d'Aurore : arc gris, arc cobalt rempli, aiguille encre de -90° à +90°. */
export function Gauge({ value, size }: { value: number; size: number }) {
  const v = Math.max(0, Math.min(1, value))
  return (
    <svg viewBox="0 0 200 118" width={size} aria-hidden="true">
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--line)" strokeWidth="12" strokeLinecap="round" />
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--accent)" strokeWidth="12" strokeLinecap="round" strokeDasharray={ARC} strokeDashoffset={(ARC * (1 - v)).toFixed(1)} />
      <g transform={`rotate(${Math.round(-90 + 180 * v)} 100 100)`}>
        <line x1="100" y1="100" x2="100" y2="40" stroke="var(--ink)" strokeWidth="6" strokeLinecap="round" />
        <circle cx="100" cy="100" r="9" fill="var(--ink)" />
      </g>
    </svg>
  )
}

function headline(s: ProfileState): { kicker: string; title: string; text: string } {
  if (s.step === 4) return { kicker: 'Votre profil', title: `Votre profil correspond aux critères de : ${s.criteria.join(', ')}.`, text: 'Notre équipe a étudié vos comptes et votre activité. Vous pouvez lancer un financement : votre dossier part avec un profil complet.' }
  if (s.step === 3) return { kicker: 'Votre profil', title: 'Votre profil a été analysé par notre équipe.', text: 'Vos pièces sont complètes et relues. Vous pouvez lancer un financement : votre dossier part avec un profil complet.' }
  if (s.step === 2) return { kicker: 'Votre profil', title: 'Votre profil est complet : votre dossier peut être étudié.', text: 'Notre équipe relit vos comptes et votre activité.' }
  if (s.toDo.length === 0) return { kicker: 'Prochaine étape', title: 'Vos pièces sont en vérification.', text: 'Notre équipe les relit. Vous serez prévenu si l’une d’elles doit être remplacée.' }
  const n = s.toDo.length
  return {
    kicker: 'Prochaine étape',
    title: `Il reste ${n} élément${n > 1 ? 's' : ''} à fournir, environ ${s.minutes} minutes.`,
    text: 'Dès que votre profil est complet, notre équipe peut étudier votre dossier et le présenter aux financeurs.',
  }
}

/** En-tête de « Mon profil » : la jauge des pièces validées et la progression en quatre étapes. */
export default function ProfileHero({ state }: { state: ProfileState }) {
  const h = headline(state)
  const ratio = state.total ? state.done / state.total : 0
  return (
    <section className="ev-card px-5 sm:px-6 py-5 grid gap-5 sm:grid-cols-[170px_1fr] items-center" aria-label="Progression du profil">
      <div className="text-center">
        <div className="mx-auto w-[130px] sm:w-[150px]"><Gauge value={ratio} size={150} /></div>
        <p className="ev-mono text-xl mt-1" style={{ color: 'var(--ink)' }}>{state.done} / {state.total}</p>
        <p className="text-xs" style={{ color: 'var(--ink-3)' }}>pièces validées</p>
      </div>
      <div className="min-w-0">
        <p className="ev-kicker">{h.kicker}</p>
        <p className="mt-1.5 text-lg font-semibold" style={{ color: 'var(--ink)', letterSpacing: '-0.01em', lineHeight: 1.3 }}>{h.title}</p>
        <p className="mt-1 text-sm" style={{ color: 'var(--ink-3)' }}>{h.text}</p>
        <ol className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Étapes du profil">
          {PROFILE_STEPS.map((label, i) => {
            const n = i + 1
            const cur = n === state.step
            return (
              <li key={label} aria-current={cur ? 'step' : undefined} className="pt-2 text-xs"
                style={{ borderTop: `3px solid ${cur ? 'var(--accent)' : n < state.step ? 'var(--ink)' : 'var(--line)'}`, color: cur ? 'var(--ink)' : n < state.step ? 'var(--ink-2)' : 'var(--ink-3)', fontWeight: cur ? 600 : 400 }}>
                {label}
              </li>
            )
          })}
        </ol>
        {state.step === 4 && <p className="mt-3 text-xs" style={{ color: 'var(--ink-3)' }}>Sous réserve d&apos;acceptation du dossier par le financeur.</p>}
      </div>
    </section>
  )
}
