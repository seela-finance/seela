/**
 * Gabarit Aurore commun des emails de la plateforme (lot 2, maquette validée le 10/12/2026) :
 * le logo, une phrase qui dit l'essentiel, le détail en rangées à filets, un seul bouton, une ligne de signature.
 * HTML en tableaux et styles en ligne (clients mail), lisible en mode sombre.
 * Toute valeur passée ici est échappée : le texte libre (motif, message de l'équipe) ne peut pas injecter de HTML.
 */

// La voûte du logo, rendue en PNG depuis le path MARK_D (public/email/) : Gmail retire les SVG des emails.
const ASSET_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.everlease.fr').replace(/\/+$/, '')

export const EMAIL_DISCLAIMER = "Montants indicatifs, hors assurance et services. Sous réserve d'acceptation du dossier par le financeur."

/** Marqueurs de la ligne de signature : `sendEmail` la remplace par celle du responsable du dossier. */
export const SIGNATURE_START = '<!--ev-signature-->'
export const SIGNATURE_END = '<!--/ev-signature-->'
export const DEFAULT_SIGNATURE = "L'équipe everlease · répondez à cet email pour nous écrire."

export function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export type EmailSpec = {
  /** Texte d'aperçu dans la boîte de réception (sinon : le texte principal). */
  preheader?: string
  /** Petite ligne au-dessus du titre (ex. « Four mixte · 15 000 € HT »). */
  kicker?: string
  title: string
  /** Paragraphe principal ; les retours à la ligne sont conservés. */
  text: string
  /** Montant mis en avant (loyer). */
  highlight?: { label: string; value: string; unit?: string; note?: string }
  /** Rangées libellé / valeur ; `mono` pour un montant. */
  rows?: { label: string; value: string; mono?: boolean }[]
  /** Liste numérotée (ex. pièces à déposer), avec une précision facultative. */
  steps?: { label: string; hint?: string }[]
  /** Encadré de texte libre (motif de refus, message de l'équipe). */
  quote?: { label?: string; text: string }
  cta?: { label: string; href: string }
  /** Ajoute la mention indicative complète (obligatoire dès qu'un montant de loyer figure). */
  disclaimer?: boolean
  /** Ligne fine après le bouton (ex. validité d'un lien). */
  footnote?: string
}

const C = {
  paper: '#F2F3F4', card: '#FFFFFF', ink: '#141517', ink2: '#45484D', ink3: '#6B6F76', line: '#DCDEE1', soft: '#F2F3F4', accent: '#1F3BFF',
}
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
const DISPLAY = "'Bricolage Grotesque',Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif"

// Texte entre balises : l'apostrophe n'a pas besoin d'être échappée (attributs toujours entre guillemets doubles)
const txt = (s: string) => esc(s).replace(/&#39;/g, "'")
const br = (s: string) => txt(s).replace(/\r?\n/g, '<br>')

export function renderEmail(spec: EmailSpec): string {
  const td = (content: string, pad = '0 28px') => `<tr><td class="ev-pad" style="padding:${pad}">${content}</td></tr>`
  const cell = `border-top:1px solid ${C.line};padding:11px 0;font-family:${FONT};font-size:14px;line-height:1.45`

  const rows = (spec.rows ?? []).map(r =>
    `<tr><td class="ev-line ev-ink3" style="${cell};color:${C.ink3}">${txt(r.label)}</td><td class="ev-line ev-ink" style="${cell};color:${C.ink};text-align:right;${r.mono ? `font-family:${MONO};font-weight:500` : ''}">${txt(r.value)}</td></tr>`).join('')
  const steps = (spec.steps ?? []).map((s, i) =>
    `<tr><td class="ev-line ev-ink3" style="${cell};width:30px;vertical-align:top;font-family:${MONO};color:${C.ink3}">${String(i + 1).padStart(2, '0')}</td><td class="ev-line ev-ink" style="${cell};color:${C.ink}">${txt(s.label)}${s.hint ? `<div class="ev-ink3" style="font-size:12.5px;color:${C.ink3};margin-top:2px">${txt(s.hint)}</div>` : ''}</td></tr>`).join('')

  const blocks = [
    td(`<img class="ev-logo-light" src="${ASSET_URL}/email/everlease-mark.png" width="26" height="13" alt="" style="display:inline-block;vertical-align:middle;border:0"><!--[if !mso]><!--><img class="ev-logo-dark" src="${ASSET_URL}/email/everlease-mark-paper.png" width="26" height="13" alt="" style="display:none;vertical-align:middle;border:0"><!--<![endif]--><span class="ev-ink" style="font-family:${FONT};font-weight:600;font-size:16px;letter-spacing:-0.03em;color:${C.ink};margin-left:5px;vertical-align:middle">everlease</span>`, '28px 28px 0'),
    td(`${spec.kicker ? `<div class="ev-ink3" style="font-family:${MONO};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.ink3};margin-bottom:10px">${txt(spec.kicker)}</div>` : ''}<h1 class="ev-ink" style="margin:0;font-family:${DISPLAY};font-weight:600;font-size:25px;line-height:1.15;letter-spacing:-0.025em;color:${C.ink}">${txt(spec.title)}</h1><p class="ev-ink2" style="margin:12px 0 0;font-family:${FONT};font-size:15px;line-height:1.55;color:${C.ink2}">${br(spec.text)}</p>`, '26px 28px 0'),
  ]
  if (spec.highlight) {
    const h = spec.highlight
    blocks.push(td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="ev-soft" style="background:${C.soft};border-radius:12px;padding:18px 20px"><div class="ev-ink3" style="font-family:${MONO};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.ink3}">${txt(h.label)}</div><div style="margin-top:6px"><span class="ev-ink" style="font-family:${MONO};font-weight:600;font-size:34px;line-height:1.1;letter-spacing:-0.04em;color:${C.ink}">${txt(h.value)}</span>${h.unit ? `<span class="ev-ink3" style="font-family:${FONT};font-size:14px;color:${C.ink3}"> ${txt(h.unit)}</span>` : ''}</div>${h.note ? `<div class="ev-ink2" style="font-family:${FONT};font-size:13px;color:${C.ink2};margin-top:8px">${txt(h.note)}</div>` : ''}</td></tr></table>`, '22px 28px 0'))
  }
  if (spec.quote) {
    blocks.push(td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="ev-quote" style="border-left:3px solid ${C.ink};padding:2px 0 2px 14px">${spec.quote.label ? `<div class="ev-ink3" style="font-family:${MONO};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${C.ink3};margin-bottom:6px">${txt(spec.quote.label)}</div>` : ''}<div class="ev-ink" style="font-family:${FONT};font-size:14px;line-height:1.5;color:${C.ink}">${br(spec.quote.text)}</div></td></tr></table>`, '20px 28px 0'))
  }
  if (rows || steps) {
    blocks.push(td(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="ev-line" style="border-bottom:1px solid ${C.line}">${rows}${steps}</table>`, '20px 28px 0'))
  }
  if (spec.cta) {
    blocks.push(td(`<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:${C.accent}"><a href="${esc(spec.cta.href)}" style="display:inline-block;padding:13px 24px;font-family:${FONT};font-size:15px;font-weight:500;line-height:1;color:#FFFFFF;text-decoration:none;border-radius:999px">${txt(spec.cta.label)}</a></td></tr></table>`, '24px 28px 0'))
  }
  if (spec.footnote) blocks.push(td(`<p class="ev-ink3" style="margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${C.ink3}">${txt(spec.footnote)}</p>`, '12px 28px 0'))
  if (spec.disclaimer) blocks.push(td(`<p class="ev-ink3" style="margin:0;font-family:${FONT};font-size:12px;line-height:1.5;color:${C.ink3}">${txt(EMAIL_DISCLAIMER)}</p>`, '16px 28px 0'))
  blocks.push(td(`<div class="ev-line ev-ink2" style="border-top:1px solid ${C.line};padding-top:16px;font-family:${FONT};font-size:13px;line-height:1.5;color:${C.ink2}">${SIGNATURE_START}${txt(DEFAULT_SIGNATURE)}${SIGNATURE_END}</div>`, '26px 28px 28px'))

  const preheader = spec.preheader ?? spec.text
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${txt(spec.title)}</title>
<style>
@media (prefers-color-scheme: dark) {
  .ev-bg { background:#0F1012 !important; }
  .ev-card { background:#17181B !important; border-color:#2A2C31 !important; }
  .ev-soft { background:#1E2026 !important; }
  .ev-ink { color:#F2F3F4 !important; }
  .ev-ink2 { color:#A7ABB3 !important; }
  .ev-ink3 { color:#8A8E96 !important; }
  .ev-line { border-color:#2A2C31 !important; }
  .ev-quote { border-color:#F2F3F4 !important; }
  .ev-logo-light { display:none !important; }
  .ev-logo-dark { display:inline-block !important; }
}
@media (max-width:600px) { .ev-pad { padding-left:20px !important; padding-right:20px !important; } }
</style></head>
<body class="ev-bg" style="margin:0;padding:0;background:${C.paper}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${txt(preheader).slice(0, 160)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="ev-bg" style="background:${C.paper}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="ev-card" style="max-width:560px;background:${C.card};border:1px solid ${C.line};border-radius:16px">
${blocks.join('\n')}
</table>
<p class="ev-ink3" style="max-width:560px;margin:14px auto 0;font-family:${FONT};font-size:11.5px;line-height:1.5;color:${C.ink3};text-align:center">everlease · financement locatif pour les professionnels</p>
</td></tr></table>
</body></html>`
}

/** Remplace la ligne de signature par celle du responsable du dossier (prénom seul). */
export function withSignature(html: string, ownerName: string | null | undefined): string {
  const first = (ownerName ?? '').trim().split(/\s+/)[0]
  if (!first) return html
  const start = html.indexOf(SIGNATURE_START)
  const end = html.indexOf(SIGNATURE_END)
  if (start < 0 || end < start) return html
  const line = `${txt(first)}, pour l'équipe everlease · répondez à cet email pour lui écrire.`
  return html.slice(0, start + SIGNATURE_START.length) + line + html.slice(end)
}
