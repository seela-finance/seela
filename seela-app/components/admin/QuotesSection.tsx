import { Section, eur, fmtDate } from '@/components/admin/ui'
import { AddQuoteButton, LineToggle, QuoteExclusion } from '@/components/admin/QuoteTools'
import { dossierTotal, linesByQuote, quoteTotal, type RequestQuote } from '@/lib/request-quotes'

// Plusieurs devis par dossier : la fiche dossier montre chaque devis avec ses lignes, son montant retenu,
// son fichier ; l'équipe ajoute, écarte ou réintègre un devis et coche les lignes tant qu'aucune offre n'est choisie.

export type QuoteLine = {
  id: string
  quote_id: string | null
  description: string | null
  quantity: number | null
  unit_price: number | null
  total_price: number | null
  category: string | null
  selected: boolean | null
}

type Props = {
  requestId: string
  quotes: (RequestQuote & { fileUrl: string | null })[]
  /** Dossier sans devis enregistré (avant la migration, ou sans document) : un seul groupe, aux références du dossier. */
  fallback: Pick<RequestQuote, 'supplier_name' | 'document_number' | 'document_date' | 'document_type'> & { fileUrl: string | null }
  lines: QuoteLine[]
  canEdit: boolean
  frozen: boolean
}

export default function QuotesSection({ requestId, quotes, fallback, lines, canEdit, frozen }: Props) {
  const groups = quotes.length
    ? linesByQuote(quotes, lines).map(g => ({ quote: g.quote as RequestQuote & { fileUrl: string | null }, lines: g.lines }))
    : [{ quote: null, lines }]
  const total = quotes.length ? dossierTotal(quotes, lines) : dossierTotal([], lines.map(l => ({ ...l, quote_id: null })))
  const several = groups.length > 1
  const editable = canEdit && !frozen

  return (
    <Section
      title={several ? `Devis du dossier (${groups.length})` : 'Devis et lignes'}
      right={<span className="text-xs" style={{ color: 'var(--ink-3)' }}>Montant retenu : <span className="ev-mono" data-testid="montant-retenu">{eur(total, 2)}</span></span>}
    >
      {frozen && canEdit && (
        <p className="px-4 py-2 text-xs" style={{ color: 'var(--ink-3)', borderBottom: '1px solid var(--line)' }}>Une offre est choisie : les devis de ce dossier sont figés.</p>
      )}
      <div className="divide-y divide-[var(--line)]">
        {groups.map(({ quote, lines: rows }, i) => {
          const meta = quote ?? fallback
          const excluded = !!quote?.excluded_at
          const fileUrl = quote ? quote.fileUrl : fallback.fileUrl
          const kind = meta.document_type === 'facture' ? 'Facture' : 'Devis'
          return (
            <div key={quote?.id ?? 'unique'} data-testid="devis-du-dossier">
              <div className="px-4 py-3 flex flex-wrap items-start justify-between gap-3" style={{ background: 'var(--paper)' }}>
                <div className="min-w-0">
                  <p className="ev-kicker">{kind} {several ? i + 1 : ''}{excluded && <span className="ev-tag ml-2">Écarté</span>}</p>
                  <p className="text-sm font-medium mt-0.5" style={{ color: 'var(--ink)', textDecoration: excluded ? 'line-through' : undefined }}>
                    {meta.supplier_name ?? 'Fournisseur non lu'}
                  </p>
                  <p className="text-xs ev-mono" style={{ color: 'var(--ink-3)' }}>
                    {[meta.document_number && `N° ${meta.document_number}`, meta.document_date && fmtDate(meta.document_date)].filter(Boolean).join(' · ') || '—'}
                  </p>
                  {excluded && quote?.excluded_reason && <p className="text-xs mt-1" style={{ color: 'var(--ink-2)' }}>Motif : {quote.excluded_reason}</p>}
                </div>
                <div className="flex flex-wrap items-start gap-4">
                  <div className="text-right">
                    <p className="text-xs" style={{ color: 'var(--ink-3)' }}>Retenu</p>
                    <p className="ev-mono text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                      {eur(quote ? quoteTotal(quote, rows) : rows.filter(l => l.selected).reduce((s, l) => s + Number(l.total_price ?? 0), 0), 2)}
                    </p>
                  </div>
                  {fileUrl && <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-medium hover:opacity-70 mt-1" style={{ color: 'var(--ink)' }}>Ouvrir</a>}
                  {editable && quote && several && <QuoteExclusion requestId={requestId} quoteId={quote.id} excluded={excluded} />}
                </div>
              </div>
              {rows.length === 0 ? (
                <p className="px-4 py-4 text-sm" style={{ color: 'var(--ink-3)' }}>Aucune ligne extraite.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left">
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--line)' }}>
                        {['Financée', 'Description', 'Catégorie', 'Qté', 'PU HT', 'Total HT'].map(h => <th key={h} className="ev-kicker px-4 py-2">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(l => (
                        <tr key={l.id} style={{ borderBottom: '1px solid var(--line)', opacity: l.selected && !excluded ? 1 : 0.5 }}>
                          <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>
                            {editable && quote
                              ? <LineToggle requestId={requestId} lineId={l.id} selected={!!l.selected} label={l.description ?? 'ligne'} disabled={excluded} />
                              : l.selected ? 'Oui' : 'Non'}
                          </td>
                          <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>{l.description ?? '—'}</td>
                          <td className="px-4 py-2.5 text-sm" style={{ color: 'var(--ink-3)' }}>{l.category ?? '—'}</td>
                          <td className="ev-mono px-4 py-2.5 text-sm" style={{ color: 'var(--ink)' }}>{l.quantity ?? '—'}</td>
                          <td className="ev-mono px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink)' }}>{eur(l.unit_price, 2)}</td>
                          <td className="ev-mono px-4 py-2.5 text-sm whitespace-nowrap" style={{ color: 'var(--ink)' }}>{eur(l.total_price, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {editable && <div style={{ borderTop: '1px solid var(--line)' }}><AddQuoteButton requestId={requestId} /></div>}
    </Section>
  )
}
