import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Logo from '@/components/Logo'
import { createAdminClient, isServiceRoleConfigured } from '@/lib/supabase/admin'
import { loadShareContext, logShareEvent, type ShareContext } from '@/lib/transmission-store'
import { requestLabel } from '@/lib/request-label'
import type { SharedDoc } from '@/lib/transmission'

// Lot 5 : page d'un dossier pour un financeur, ouverte par le lien que l'équipe lui envoie (docs/transmission.md).
// Sans compte. Chaque ouverture et chaque téléchargement est noté ; le lien ne montre rien des autres financeurs.

export const metadata: Metadata = { title: 'Dossier de financement · everlease', robots: { index: false, follow: false }, referrer: 'no-referrer' }
export const dynamic = 'force-dynamic'

const EUR = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const DATE = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' })

/** Aperçus de liens (messageries, antivirus des boîtes mail) : ils ouvrent la page sans que personne la lise. */
const PREVIEW_AGENT = /bot|crawl|spider|preview|slack|whatsapp|facebookexternalhit|linkedin|skype|teams|safelinks|proofpoint|mimecast|barracuda|outlook|google-?read/i

const AVIS: Record<string, { label: string; tone: string }> = {
  favorable: { label: 'Favorable', tone: 'ev-tag--ok' },
  favorable_sous_reserve: { label: 'Favorable sous réserve', tone: 'ev-tag--ok' },
  a_completer: { label: 'À compléter', tone: 'ev-tag--warning' },
  defavorable: { label: 'Défavorable', tone: 'ev-tag--danger' },
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const ctx = isServiceRoleConfigured() ? await loadShareContext(createAdminClient(), token).catch(() => null) : null
  if (!ctx) return <Unavailable />

  const agent = (await headers()).get('user-agent') ?? ''
  if (!PREVIEW_AGENT.test(agent)) await logShareEvent(createAdminClient(), ctx.linkId, 'open').catch(() => null)

  return <Dossier ctx={ctx} token={token} />
}

function Unavailable() {
  return (
    <main className="min-h-screen flex items-center justify-center px-5" style={{ background: 'var(--paper)' }}>
      <div className="ev-card p-8 max-w-md w-full">
        <Logo size="sm" />
        <h1 className="ev-display mt-8" style={{ fontSize: 26 }}>Ce lien n’est plus actif</h1>
        <p className="mt-3 text-sm" style={{ color: 'var(--ink-2)' }}>
          Il a expiré ou a été remplacé. Demandez un nouveau lien à votre contact everlease, en répondant à son email.
        </p>
      </div>
    </main>
  )
}

function cityOf(address: string | null): string | null {
  return address?.match(/\d{5}\s+([^,]+)$/)?.[1]?.trim() ?? null
}

function assetOf(ctx: ShareContext): string {
  if (ctx.request.asset_label) return ctx.request.asset_label
  const lines = (ctx.request.line_items ?? []).filter(l => l.selected !== false && l.description).map(l => l.description!)
  if (lines.length === 0) return 'Équipement professionnel'
  return lines.length === 1 ? lines[0] : `${lines[0]} et ${lines.length - 1} autre${lines.length > 2 ? 's' : ''} ligne${lines.length > 2 ? 's' : ''}`
}

function Dossier({ ctx, token }: { ctx: ShareContext; token: string }) {
  const { request, company, analysis, docs, contact } = ctx
  const companyName = company?.name ?? 'Société'
  const facts = [
    company?.legal_form,
    company?.siren ? `SIREN ${company.siren.replace(/(\d{3})(?=\d)/g, '$1 ')}` : null,
    company?.naf_code ? `NAF ${company.naf_code}` : null,
    company?.creation_year ? `créée en ${company.creation_year}` : null,
    cityOf(company?.address ?? null),
  ].filter(Boolean)
  const devis = docs.materiel[0] ?? null
  const avis = analysis ? AVIS[analysis.avis] : null

  return (
    <main className="min-h-screen pb-16" style={{ background: 'var(--paper)' }}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6">
        <div className="ev-card overflow-hidden" style={{ borderRadius: 20 }}>
          <header className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
            <Logo size="sm" />
            <span className="text-sm" style={{ color: 'var(--ink-3)' }}>Dossier transmis à {ctx.leaserName} · confidentiel</span>
          </header>

          <section className="px-5 sm:px-6 py-7" style={{ borderBottom: '1px solid var(--line)' }}>
            <p className="ev-kicker">Demande de financement · réf. {requestLabel(request)}</p>
            <h1 className="ev-display mt-3" style={{ fontSize: 'clamp(26px, 4vw, 38px)' }}>{companyName}, {assetOf(ctx).toLowerCase()}</h1>
            {facts.length > 0 && <p className="mt-3 text-sm" style={{ color: 'var(--ink-2)' }}>{facts.join(' · ')}</p>}
          </section>

          <dl className="grid grid-cols-2 sm:grid-cols-3" style={{ gap: 1, background: 'var(--line)', borderBottom: '1px solid var(--line)' }}>
            <Figure label="Montant HT" value={request.total_amount != null ? EUR(Number(request.total_amount)) : '—'} mono />
            <Figure label="Durée souhaitée" value={request.duration_months ? `${request.duration_months} mois` : '—'} mono />
            <div className="px-5 sm:px-6 py-4 col-span-2 sm:col-span-1" style={{ background: 'var(--surface)' }}>
              <dt className="ev-kicker">Fournisseur</dt>
              <dd className="mt-1.5 font-medium" style={{ fontSize: 17 }}>
                {devis
                  ? <a href="#materiel" style={{ color: 'var(--accent)', textDecoration: 'underline' }}>{request.supplier_name ? `${request.supplier_name}, voir le devis` : 'Voir le devis'}</a>
                  : request.supplier_name ?? '—'}
              </dd>
            </div>
          </dl>

          <div className="grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="px-5 sm:px-6 py-6 flex flex-col gap-8">
              {analysis && (
                <section>
                  <h2 className="ev-display" style={{ fontSize: 20 }}>Lecture d’everlease</h2>
                  <p className="text-sm mt-1" style={{ color: 'var(--ink-3)' }}>Préparée par notre outil d’analyse, relue par notre équipe.</p>
                  {avis && <p className="mt-3"><span className={`ev-tag ${avis.tone}`}>{avis.label}</span></p>}
                  <p className="mt-3 text-sm" style={{ color: 'var(--ink-2)', lineHeight: 1.65 }}>{analysis.synthese}</p>
                  <Points title="Points forts" items={analysis.points_forts} />
                  <Points title="Points de vigilance" items={analysis.points_vigilance} />
                </section>
              )}
              <DocList id="materiel" title="Le matériel" docs={docs.materiel} token={token} empty="Le devis n’est pas encore joint : votre contact everlease vous l’envoie." />
              <DocList id="societe" title="La société" docs={docs.societe} token={token} empty="Aucune pièce validée pour l’instant." />
            </div>

            <aside className="px-5 sm:px-6 py-6 flex flex-col gap-8 md:border-l" style={{ borderColor: 'var(--line)', borderTop: '1px solid var(--line)' }}>
              {ctx.submission.credit_note_path && (
                <section>
                  <h2 className="ev-display" style={{ fontSize: 20 }}>Note de crédit</h2>
                  <p className="text-sm mt-1" style={{ color: 'var(--ink-3)' }}>Préparée par everlease pour {ctx.leaserName}</p>
                  <a href={`/f/${token}/d/note`} className="ev-btn ev-btn--primary mt-4">Ouvrir la note</a>
                </section>
              )}
              {contact && (
                <section>
                  <h2 className="ev-display" style={{ fontSize: 20 }}>Votre contact everlease</h2>
                  <dl className="mt-3 grid grid-cols-[6rem_minmax(0,1fr)] gap-y-1.5 text-sm">
                    <dt style={{ color: 'var(--ink-3)' }}>Nom</dt><dd>{contact.name}</dd>
                    {contact.email && <><dt style={{ color: 'var(--ink-3)' }}>Email</dt><dd className="break-all"><a href={`mailto:${contact.email}`} style={{ color: 'var(--accent)' }}>{contact.email}</a></dd></>}
                  </dl>
                  <p className="text-sm mt-3" style={{ color: 'var(--ink-3)' }}>Pour une question ou une pièce en plus, répondez à son email.</p>
                </section>
              )}
            </aside>
          </div>

          <p className="text-xs px-5 sm:px-6 py-4" style={{ color: 'var(--ink-3)', borderTop: '1px solid var(--line)' }}>
            Lien personnel, valable jusqu’au {DATE(ctx.expiresAt)}. Chaque ouverture et chaque téléchargement est enregistré.
            {request.consent_at && <> Le client a autorisé everlease à transmettre ce dossier aux financeurs partenaires pour étude, le {DATE(request.consent_at)}.</>}
          </p>
        </div>
      </div>
    </main>
  )
}

function Figure({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="px-5 sm:px-6 py-4" style={{ background: 'var(--surface)' }}>
      <dt className="ev-kicker">{label}</dt>
      <dd className={`mt-1.5 font-semibold ${mono ? 'ev-mono' : ''}`} style={{ fontSize: 22 }}>{value}</dd>
    </div>
  )
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div className="mt-5">
      <p className="ev-kicker">{title}</p>
      <ul className="mt-2 flex flex-col gap-1 text-sm list-disc pl-5" style={{ color: 'var(--ink-2)' }}>
        {items.map(i => <li key={i}>{i}</li>)}
      </ul>
    </div>
  )
}

function DocList({ id, title, docs, token, empty }: { id: string; title: string; docs: SharedDoc[]; token: string; empty: string }) {
  return (
    <section id={id} style={{ scrollMarginTop: 24 }}>
      <h2 className="ev-display" style={{ fontSize: 20 }}>{title}</h2>
      {docs.length === 0
        ? <p className="text-sm mt-2" style={{ color: 'var(--ink-3)' }}>{empty}</p>
        : (
          <ul className="mt-2 divide-y divide-[var(--line)]">
            {docs.map(d => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-medium">{d.label}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--ink-3)' }}>{d.detail}</p>
                </div>
                <a href={`/f/${token}/d/${d.id}`} className="ev-btn ev-btn--ghost ev-btn--sm">Télécharger</a>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
