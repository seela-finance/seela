import Link from 'next/link'
import TopActions from '@/components/TopActions'
import PieceRow from '@/components/PieceRow'
import { Gauge } from '@/components/ProfileHero'
import ConsentBox from '@/components/ConsentBox'
import { dossierToDo, minutesFor, type DossierChecklist } from '@/lib/dossier'

const STEPS = ['Dossier préparé', 'Vos pièces', 'Relecture', 'Financeurs'] as const

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ev-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <h2 className="ev-kicker">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

const eur = (n: number | null) => (n == null ? '—' : `${Math.round(n).toLocaleString('fr-FR')} €`)

/**
 * Page d'un dossier préparé par notre équipe (lot 4), tant qu'il manque des pièces : ce qui reste à déposer,
 * ce qui renforce le dossier, ce qui est reçu, le besoin et le responsable. Dès que tout est validé, le dossier
 * passe « transmis » et la page des offres reprend la main.
 */
export default function DossierPreparation({ requestId, companyId, assetLabel, amount, durationMonths, ownerName, checklist, progress, canUpload = true, consentAt = null }: {
  requestId: string; companyId: string; assetLabel: string | null; amount: number | null; durationMonths: number | null
  ownerName: string | null; checklist: DossierChecklist; progress: { done: number; total: number; complete: boolean }; canUpload?: boolean
  /** Accord du client à la transmission (lot 5) : sans lui, le dossier complet n'est pas transmis. */
  consentAt?: string | null
}) {
  const ref = `C-${requestId.slice(0, 4).toUpperCase()}-${requestId.slice(4, 8).toUpperCase()}`
  const toDo = dossierToDo(checklist)
  const received = checklist.required.filter(r => !toDo.includes(r))
  const n = toDo.length
  const step = n > 0 ? 2 : 3
  const title = n > 0
    ? `Il reste ${n} pièce${n > 1 ? 's' : ''} à déposer, environ ${minutesFor(n)} minutes.`
    : progress.complete && !consentAt ? 'Vos pièces sont validées : il manque votre accord.'
    : 'Vos pièces sont en vérification.'
  const text = n > 0
    ? 'Notre équipe a préparé votre dossier après votre appel. Dès que ces pièces sont là, nous le relisons et le présentons aux financeurs.'
    : 'Notre équipe les relit. Vous serez prévenu si l’une d’elles doit être remplacée, puis dès que le dossier part aux financeurs.'

  return (
    <div>
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden gap-2" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <Link href="/app/offres" className="text-sm transition-colors hover:text-[var(--ink)]" style={{ color: 'var(--ink-3)' }}>Offres</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="ev-mono text-sm font-medium truncate min-w-0" style={{ color: 'var(--ink)' }}>{ref}</span>
        <TopActions />
      </div>

      <div className="px-4 sm:px-8 py-6 sm:py-9 max-w-6xl space-y-4">
        <div className="mb-2">
          <p className="ev-kicker mb-2">Dossier {ref} · préparé par notre équipe</p>
          <h1 className="ev-display" style={{ fontSize: 'clamp(24px, 3.2vw, 34px)', color: 'var(--ink)', lineHeight: 1.08 }}>{assetLabel ?? 'Votre financement'}</h1>
          <p className="text-sm sm:text-[15px] mt-2" style={{ color: 'var(--ink-2)' }}>
            <span className="ev-mono" style={{ color: 'var(--ink)' }}>{eur(amount)} HT</span> à financer{durationMonths ? ` · ${durationMonths} mois souhaités` : ''}
          </p>
        </div>

        <section className="ev-card px-5 sm:px-6 py-5 grid gap-5 sm:grid-cols-[170px_1fr] items-center" aria-label="Progression du dossier">
          <div className="text-center">
            <div className="mx-auto w-[130px] sm:w-[150px]"><Gauge value={progress.total ? progress.done / progress.total : 0} size={150} /></div>
            <p className="ev-mono text-xl mt-1" style={{ color: 'var(--ink)' }} data-testid="progression">{progress.done} / {progress.total}</p>
            <p className="text-xs" style={{ color: 'var(--ink-3)' }}>pièces validées</p>
          </div>
          <div className="min-w-0">
            <p className="ev-kicker">Prochaine étape</p>
            <p className="mt-1.5 text-lg font-semibold" style={{ color: 'var(--ink)', letterSpacing: '-0.01em', lineHeight: 1.3 }}>{title}</p>
            <p className="mt-1 text-sm" style={{ color: 'var(--ink-3)' }}>{text}</p>
            <ol className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Étapes du dossier">
              {STEPS.map((label, i) => {
                const k = i + 1, cur = k === step
                return (
                  <li key={label} aria-current={cur ? 'step' : undefined} className="pt-2 text-xs"
                    style={{ borderTop: `3px solid ${cur ? 'var(--accent)' : k < step ? 'var(--ink)' : 'var(--line)'}`, color: cur ? 'var(--ink)' : k < step ? 'var(--ink-2)' : 'var(--ink-3)', fontWeight: cur ? 600 : 400 }}>
                    {label}
                  </li>
                )
              })}
            </ol>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] items-start">
          <div className="grid gap-4 min-w-0">
            {!canUpload && (
              <p role="status" className="ev-alert ev-alert--warning text-sm">
                Votre compte est rattaché à une autre société : envoyez vos pièces en réponse à l’email de notre équipe, nous les déposons pour vous.
              </p>
            )}
            {!consentAt && <ConsentBox requestId={requestId} />}
            {canUpload && toDo.length > 0 && (
              <Card title="À faire" right={<span className="ev-tag ev-tag--warning"><span className="ev-tag__dot" />À compléter</span>}>
                <ul className="divide-y divide-[var(--line)]">
                  {toDo.map(row => <PieceRow key={row.key} row={row} companyId={companyId} mode="todo" />)}
                </ul>
              </Card>
            )}
            {canUpload && checklist.bonus.length > 0 && (
              <Card title="Pour renforcer votre dossier" right={<span className="text-xs" style={{ color: 'var(--ink-3)' }}>Facultatif</span>}>
                <p className="px-4 sm:px-5 pt-3 text-xs" style={{ color: 'var(--ink-3)', lineHeight: 1.6 }}>
                  Pas obligatoires, mais elles aident le financeur à dire oui.
                </p>
                <ul className="divide-y divide-[var(--line)]">
                  {checklist.bonus.map(row => <PieceRow key={row.key} row={row} companyId={companyId} mode="bonus" />)}
                </ul>
              </Card>
            )}
            {received.length > 0 && (
              <Card title="Pièces reçues">
                <ul className="divide-y divide-[var(--line)]">
                  {received.map(row => <PieceRow key={row.key} row={row} companyId={companyId} mode="status" />)}
                </ul>
              </Card>
            )}
          </div>

          <div className="grid gap-4 min-w-0">
            <Card title="Votre demande">
              <dl className="divide-y divide-[var(--line)] text-sm">
                <div className="px-4 sm:px-5 py-3 flex justify-between gap-3"><dt style={{ color: 'var(--ink-3)' }}>Matériel</dt><dd className="text-right" style={{ color: 'var(--ink)' }}>{assetLabel ?? '—'}</dd></div>
                <div className="px-4 sm:px-5 py-3 flex justify-between gap-3"><dt style={{ color: 'var(--ink-3)' }}>Montant HT</dt><dd className="ev-mono" style={{ color: 'var(--ink)' }}>{eur(amount)}</dd></div>
                <div className="px-4 sm:px-5 py-3 flex justify-between gap-3"><dt style={{ color: 'var(--ink-3)' }}>Durée souhaitée</dt><dd className="ev-mono" style={{ color: 'var(--ink)' }}>{durationMonths ? `${durationMonths} mois` : '—'}</dd></div>
                {consentAt && <div className="px-4 sm:px-5 py-3 flex justify-between gap-3"><dt style={{ color: 'var(--ink-3)' }}>Votre accord</dt><dd style={{ color: 'var(--ink)' }}>Donné le {new Date(consentAt).toLocaleDateString('fr-FR')}</dd></div>}
              </dl>
              <p className="px-4 sm:px-5 py-3 text-xs" style={{ color: 'var(--ink-3)', borderTop: '1px solid var(--line)' }}>
                Une erreur dans le besoin ? Répondez simplement à notre email, nous corrigeons le dossier.
              </p>
            </Card>
            <Card title="Votre interlocuteur">
              <div className="px-4 sm:px-5 py-4 text-sm" style={{ color: 'var(--ink-2)', lineHeight: 1.6 }}>
                <p style={{ color: 'var(--ink)' }} className="font-medium">{ownerName ?? 'Notre équipe'}</p>
                <p>Une question sur une pièce ? Répondez à nos emails : ils arrivent directement chez {ownerName ? ownerName.split(' ')[0] : 'nous'}.</p>
              </div>
            </Card>
            <p className="text-xs px-1" style={{ color: 'var(--ink-3)' }}>
              Les pièces de votre société restent dans votre profil et servent aux dossiers suivants. Sous réserve d’acceptation du dossier par le financeur.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
