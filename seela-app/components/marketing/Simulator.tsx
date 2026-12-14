'use client'

// Simulateur de location financière, pensé comme un aimant à leads :
// le loyer de la durée choisie s'affiche tout de suite (rien à donner pour
// l'obtenir), le comparatif des quatre durées et la vérification du projet par
// l'équipe se débloquent en laissant ses coordonnées. Le formulaire passe par
// l'API de lead existante (/api/contact-expert) : l'équipe reçoit la simulation
// dans la provenance (email, Slack, note CRM).
// Règles de vérité : loyer indicatif, hors assurance et services, sous réserve
// d'acceptation du dossier par le financeur ; aucun financeur nommé ; seul
// engagement, le rappel sous 24 h ouvrées.
import React from 'react'
import { IconCheck, IconLock } from '@/components/landing/icons'
import { track } from '@/lib/track'
import {
  SIM_DURATIONS, SIM_MAX_AMOUNT, SIM_MIN_AMOUNT, formatEuros, parseAmount, simulate,
  simulateAllDurations, type SimDuration,
} from '@/lib/simulateur'
import CallbackForm from './CallbackForm'

const MATERIELS = [
  'Informatique et bureautique',
  'Cuisine, CHR et métiers de bouche',
  'Médical et santé',
  'Machines et production',
  'BTP et outillage',
  'Commerce et agencement',
  'Fitness et bien-être',
  'Autre matériel',
]

const SLIDER_MAX = 150_000
const LEAD_SKIP = /fournisseur|distributeur|financeur/i

function referrerPath(): string | null {
  if (typeof document === 'undefined' || !document.referrer) return null
  try {
    const ref = new URL(document.referrer)
    return ref.host === window.location.host && ref.pathname !== window.location.pathname ? ref.pathname : null
  } catch {
    return null
  }
}

export default function Simulator({ defaultAmount = 25_000, defaultMonths = 48 as SimDuration }: {
  defaultAmount?: number
  defaultMonths?: SimDuration
}) {
  const [raw, setRaw] = React.useState(formatEuros(defaultAmount))
  const [months, setMonths] = React.useState<SimDuration>(defaultMonths)
  const [materiel, setMateriel] = React.useState('')
  const [unlocked, setUnlocked] = React.useState(false)
  // Page d'où vient le visiteur, pour que l'équipe sache quel contenu l'a amené.
  // Lue une fois côté client ; elle ne sert qu'à la provenance du lead, pas à l'affichage.
  const [from] = React.useState<string | null>(referrerPath)
  const touched = React.useRef(false)

  const amount = parseAmount(raw)
  const result = simulate(amount, months)
  const all = simulateAllDurations(amount)

  const firstTouch = () => {
    if (touched.current) return
    touched.current = true
    track('simulateur_calcul')
  }

  const onAmountText = (e: React.ChangeEvent<HTMLInputElement>) => {
    firstTouch()
    setRaw(e.target.value)
  }
  const onAmountBlur = () => {
    if (Number.isFinite(amount)) setRaw(formatEuros(amount))
  }
  const onSlider = (e: React.ChangeEvent<HTMLInputElement>) => {
    firstTouch()
    setRaw(formatEuros(Number(e.target.value)))
  }

  const origine = [
    'Simulateur location financière',
    Number.isFinite(amount) ? `${formatEuros(amount)} € HT` : null,
    `${months} mois`,
    result ? `≈ ${formatEuros(result.monthly)} € HT/mois` : null,
    materiel || null,
    from && !LEAD_SKIP.test(from) ? `depuis ${from}` : null,
  ].filter(Boolean).join(' · ')

  const tooLow = Number.isFinite(amount) && amount < SIM_MIN_AMOUNT
  const tooHigh = Number.isFinite(amount) && amount > SIM_MAX_AMOUNT

  return (
    <div className="sim">
      <div className="stage stage--hero sim__stage">
        <div className="sim__grid">
          {/* Saisie */}
          <div className="hm-card float sim__panel">
            <div className="kicker">Votre projet</div>
            <div className="field" style={{ marginTop: 16 }}>
              <label htmlFor="sim-amount">Montant de votre devis (€ HT)</label>
              <div className="sim__amount">
                <input
                  id="sim-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  value={raw}
                  onChange={onAmountText}
                  onBlur={onAmountBlur}
                  aria-describedby="sim-amount-hint"
                />
                <span aria-hidden="true">€ HT</span>
              </div>
              <input
                className="sim__range"
                type="range"
                min={SIM_MIN_AMOUNT}
                max={SLIDER_MAX}
                step={500}
                value={Number.isFinite(amount) ? Math.min(Math.max(amount, SIM_MIN_AMOUNT), SLIDER_MAX) : SIM_MIN_AMOUNT}
                onChange={onSlider}
                aria-label="Montant de votre devis"
              />
              <div id="sim-amount-hint" className="sim__hint">De {formatEuros(SIM_MIN_AMOUNT)} à {formatEuros(SIM_MAX_AMOUNT)} € HT</div>
            </div>

            <fieldset className="sim__durations">
              <legend>Durée du contrat</legend>
              <div className="sim__chips">
                {SIM_DURATIONS.map((d) => (
                  <label key={d} className={`sim__chip${d === months ? ' is-on' : ''}`}>
                    <input type="radio" name="sim-duration" value={d} checked={d === months} onChange={() => { firstTouch(); setMonths(d) }} />
                    <span className="mono">{d}</span> mois
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="field" style={{ marginTop: 18 }}>
              <label htmlFor="sim-materiel">Type de matériel <span className="sim__opt">(facultatif)</span></label>
              <select id="sim-materiel" value={materiel} onChange={(e) => { firstTouch(); setMateriel(e.target.value) }}>
                <option value="">Choisir</option>
                {MATERIELS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>

          {/* Résultat */}
          <div className="hm-card float sim__result" aria-live="polite">
            <div className="kicker">Loyer estimé</div>
            {result ? (
              <>
                <div className="sim__monthly" data-testid="sim-monthly">
                  <span className="mono">{formatEuros(result.monthly)}&nbsp;€</span>
                  <span className="sim__unit">HT / mois</span>
                </div>
                <div className="sim__meta">
                  Sur <span className="mono">{result.months}</span> mois, total des loyers <span className="mono">{formatEuros(result.total)}&nbsp;€</span> HT
                </div>
              </>
            ) : (
              <p className="sim__empty">
                {tooHigh
                  ? <>Au-delà de {formatEuros(SIM_MAX_AMOUNT)} € HT, notre équipe étudie votre projet sur mesure. Laissez vos coordonnées ci-dessous.</>
                  : tooLow
                    ? <>Le montant minimum est de {formatEuros(SIM_MIN_AMOUNT)} € HT.</>
                    : <>Saisissez le montant de votre devis.</>}
              </p>
            )}
            <ul className="sim__pts">
              <li><IconCheck size={15} />Un loyer fixe pendant toute la durée</li>
              <li><IconCheck size={15} />Votre trésorerie reste disponible</li>
              <li><IconCheck size={15} />En fin de contrat, vous renouvelez, prolongez ou restituez</li>
            </ul>
            <a className="btn btn--primary sim__cta" href="#sim-verif" onClick={() => track('simulateur_cta')}>Faire vérifier mon projet</a>
            <p className="sim__legal">
              Simulation indicative. Montants HT, hors assurance et services. Sous réserve d&apos;acceptation du dossier par le financeur.
            </p>
          </div>
        </div>
      </div>

      {/* Comparatif (débloqué par le formulaire) + formulaire */}
      <div className="sim__next" id="sim-verif">
        <div className="sim__compare">
          <div className="kicker">Comparatif des durées</div>
          <h2 className="sim__h2">Votre loyer sur 24, 36, 48 et 60 mois</h2>
          <div className="sim__table" role="table" aria-label="Loyer estimé selon la durée">
            <div className="sim__row sim__row--head" role="row">
              <span role="columnheader">Durée</span>
              <span role="columnheader">Loyer HT</span>
              <span role="columnheader">Total HT</span>
            </div>
            {all.length === 0 && <div className="sim__row" role="row"><span role="cell">Saisissez un montant entre {formatEuros(SIM_MIN_AMOUNT)} et {formatEuros(SIM_MAX_AMOUNT)} € HT.</span></div>}
            {all.map((r) => {
              const visible = unlocked || r.months === months
              return (
                <div key={r.months} className={`sim__row${r.months === months ? ' is-current' : ''}`} role="row" data-testid={`sim-row-${r.months}`}>
                  <span role="cell" className="mono">{r.months} mois</span>
                  <span role="cell" className="mono">{visible ? `${formatEuros(r.monthly)} €` : <span className="sim__mask">•••• €</span>}</span>
                  <span role="cell" className="mono">{visible ? `${formatEuros(r.total)} €` : <span className="sim__mask">•• ••• €</span>}</span>
                </div>
              )
            })}
          </div>
          {!unlocked && (
            <p className="sim__lock"><IconLock size={14} />Le comparatif complet s&apos;affiche dès que vous laissez vos coordonnées.</p>
          )}
          <p className="sim__legal">
            Exemple illustratif. Montants HT, hors assurance et services. Sous réserve d&apos;acceptation du dossier par le financeur.
          </p>
        </div>

        <CallbackForm
          anchor="sim-form"
          origine={origine}
          title="Faites vérifier votre projet"
          sub={<>Débloquez le comparatif des quatre durées. Notre équipe vous rappelle sous 24&nbsp;h ouvrées pour vérifier votre éligibilité et préparer votre dossier.</>}
          submitLabel="Débloquer mon comparatif"
          trackEvent="simulateur_lead"
          sentSub={<>Votre comparatif est affiché. Notre équipe vous rappelle sous 24&nbsp;h ouvrées au numéro indiqué. Si vous avez déjà un devis, vous pouvez le déposer dès maintenant.</>}
          onSent={() => setUnlocked(true)}
        />
      </div>
    </div>
  )
}
