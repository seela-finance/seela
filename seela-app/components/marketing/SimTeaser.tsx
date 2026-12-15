// Encart des articles du blog : une scène claire avec, à gauche, l'invitation
// à chiffrer son projet, à droite la carte d'exemple qui mène au simulateur.
// C'est le point de conversion des lecteurs du blog, entre l'article et la FAQ.
import Link from 'next/link'
import { IconArrowRight } from '@/components/landing/icons'
import { SIMULATOR_PATH } from '@/lib/simulateur'
import HeroStage from './HeroStage'

const EXAMPLE = { label: 'Équipement professionnel', total: '25 000 €', monthly: '', duration: '48 mois' }

export default function SimTeaser() {
  return (
    <div className="stage stage--soft mk-simteaser">
      <div className="mk-simteaser__text">
        <div className="kicker">Simulateur</div>
        <h2 className="lp-h2" style={{ fontSize: 28, marginTop: 12 }}>Combien coûterait votre équipement par mois&nbsp;?</h2>
        <p className="lp-lede" style={{ fontSize: 16, marginTop: 12 }}>
          Indiquez le montant de votre devis et la durée : le loyer s&apos;affiche tout de suite, sans inscription.
        </p>
        <Link className="btn btn--accent" href={SIMULATOR_PATH} style={{ marginTop: 20 }}>
          Simuler mon loyer <IconArrowRight size={14} />
        </Link>
      </div>
      <HeroStage example={EXAMPLE} />
    </div>
  )
}
