'use client'

import { useActionState, useState } from 'react'
import type { CompanyActivity } from '@/lib/profile'

type State = { ok: boolean; message: string } | null

const ROWS: [keyof CompanyActivity, string][] = [
  ['description', 'Description'],
  ['headcount', 'Effectif'],
  ['main_clients', 'Clients principaux'],
  ['seasonality', 'Saisonnalité'],
]

const show = (k: keyof CompanyActivity, v: CompanyActivity[keyof CompanyActivity]) =>
  v == null || v === '' ? null : k === 'headcount' ? `${v} salarié${Number(v) > 1 ? 's' : ''}` : String(v)

/** Activité de la société : lue, puis modifiable sur place (client ou équipe, selon l'action passée). */
export default function ActivityCard({ activity, action, companyId, footnote, canEdit = true }: {
  activity: CompanyActivity
  action: (prev: State, form: FormData) => Promise<State>
  companyId?: string
  footnote?: string
  canEdit?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [state, submit, pending] = useActionState<State, FormData>(async (prev, form) => {
    const res = await action(prev, form)
    if (res?.ok) setEditing(false)
    return res
  }, null)
  const empty = ROWS.every(([k]) => show(k, activity[k]) == null)

  return (
    <section className="ev-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <h2 className="ev-kicker">Activité</h2>
        {canEdit && !editing && <button type="button" onClick={() => setEditing(true)} className="ev-btn ev-btn--ghost ev-btn--sm">Modifier</button>}
      </div>
      {editing ? (
        <form action={submit} className="px-4 sm:px-5 py-4 grid gap-3">
          {companyId && <input type="hidden" name="companyId" value={companyId} />}
          <label className="grid gap-1 text-sm"><span style={{ color: 'var(--ink-2)' }}>Description</span>
            <textarea name="description" rows={3} maxLength={600} defaultValue={activity.description ?? ''} className="ev-input" placeholder="Ce que fait la société, ses sites, ses projets" />
          </label>
          <label className="grid gap-1 text-sm"><span style={{ color: 'var(--ink-2)' }}>Effectif (salariés)</span>
            <input name="headcount" inputMode="numeric" defaultValue={activity.headcount ?? ''} className="ev-input" />
          </label>
          <label className="grid gap-1 text-sm"><span style={{ color: 'var(--ink-2)' }}>Clients principaux</span>
            <input name="main_clients" maxLength={300} defaultValue={activity.main_clients ?? ''} className="ev-input" placeholder="Particuliers, entreprises, collectivités…" />
          </label>
          <label className="grid gap-1 text-sm"><span style={{ color: 'var(--ink-2)' }}>Saisonnalité</span>
            <input name="seasonality" maxLength={300} defaultValue={activity.seasonality ?? ''} className="ev-input" placeholder="Mois forts, mois creux" />
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={pending} className="ev-btn ev-btn--primary ev-btn--sm">{pending ? 'En cours…' : 'Enregistrer l’activité'}</button>
            <button type="button" onClick={() => setEditing(false)} className="text-xs underline" style={{ color: 'var(--ink-3)' }}>Annuler</button>
          </div>
        </form>
      ) : empty ? (
        <p className="px-4 sm:px-5 py-4 text-sm" style={{ color: 'var(--ink-3)' }}>Pas encore renseignée.</p>
      ) : (
        <dl className="divide-y divide-[var(--line)]">
          {ROWS.map(([k, label]) => (
            <div key={k} className="grid grid-cols-[120px_1fr] gap-4 px-4 sm:px-5 py-2.5 text-sm">
              <dt style={{ color: 'var(--ink-3)' }}>{label}</dt>
              <dd style={{ color: show(k, activity[k]) ? 'var(--ink)' : 'var(--ink-3)' }}>{show(k, activity[k]) ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {state && <p role="status" className="px-4 sm:px-5 pb-3 text-sm" style={{ color: state.ok ? 'var(--ok)' : 'var(--danger)' }}>{state.message}</p>}
      {footnote && !editing && <p className="px-4 sm:px-5 py-2.5 text-xs" style={{ color: 'var(--ink-3)', borderTop: '1px solid var(--line)' }}>{footnote}</p>}
    </section>
  )
}
