import type { Metadata } from 'next'
import Breadcrumbs from '@/components/marketing/Breadcrumbs'
import { CONTACT_EMAIL } from '@/lib/seo/site'

// Politique de communication par email (anti-spam), publique et indexable.
// Version française puis version anglaise : les textes sont ceux validés par
// l'équipe, à ne pas reformuler. Même gabarit que les mentions légales.
export const metadata: Metadata = {
  title: 'Politique email',
  description:
    "Politique de communication par email d'everlease : pas d'emails commerciaux en masse non sollicités, désinscription simple, signalement d'abus.",
  alternates: { canonical: '/politique-email' },
}

function Contact() {
  return <a className="mk-article__link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
}

export default function PolitiqueEmail() {
  return (
    <main>
      <header className="lp-section mk-head" style={{ paddingBottom: 24 }}>
        <div className="lp-wrap">
          <div className="mk-measure">
            <Breadcrumbs items={[{ name: 'Accueil', path: '/' }, { name: 'Politique email' }]} />
            <h1 className="lp-h1" style={{ fontSize: 36, marginTop: 18 }}>everlease – Politique de communication par email</h1>
          </div>
        </div>
      </header>

      <section className="lp-section" style={{ paddingTop: 0 }}>
        <div className="lp-wrap">
          <div className="mk-measure mk-article__body">
            <p className="mk-article__p">
              everlease n&apos;envoie pas d&apos;emails commerciaux en masse non sollicités, et n&apos;autorise personne à en
              envoyer pour promouvoir everlease, everlease.fr ou nos autres domaines.
            </p>
            <ul className="mk-article__ul">
              <li>
                Nous envoyons uniquement des emails professionnels individuels, rédigés et envoyés par des membres
                identifiés de notre équipe, à des professionnels dont le poste et l&apos;entreprise sont directement
                concernés par le financement d&apos;équipements.
              </li>
              <li>
                Nous n&apos;écrivons jamais à des adresses personnelles ou de particuliers. Nous n&apos;envoyons ni
                newsletter ni envoi de masse à des personnes non inscrites.
              </li>
              <li>
                Chaque message indique l&apos;expéditeur et la société, et permet de se désinscrire simplement. Les
                désinscriptions sont appliquées immédiatement et définitivement, sur tous nos domaines.
              </li>
              <li>Nous limitons strictement le volume quotidien envoyé depuis chaque boîte.</li>
              <li>
                Aucun apporteur, partenaire, revendeur ou tiers n&apos;est autorisé à promouvoir everlease par email non
                sollicité. Tout manquement met fin au partenariat.
              </li>
              <li>
                Notre prospection respecte les règles françaises et européennes de la prospection B2B (RGPD, intérêt
                légitime, recommandations de la CNIL).
              </li>
            </ul>
            <p className="mk-article__p">Signaler un abus ou ne plus recevoir nos messages : <Contact /></p>
            <p className="mk-article__p">Dernière mise à jour : novembre 2026</p>

            <div lang="en">
              <h2 className="mk-article__h2">everlease – Email Communication Policy</h2>
              <p className="mk-article__p">
                everlease does not send, and does not allow anyone to send, bulk unsolicited commercial email promoting
                everlease, everlease.fr or any of our domains.
              </p>
              <ul className="mk-article__ul">
                <li>
                  Only one-to-one professional emails, written and sent by named members of our team, to professionals
                  whose role and company are directly concerned by equipment financing.
                </li>
                <li>
                  We never send to personal or consumer addresses, and we never send newsletters or mass mailings to
                  people who did not subscribe.
                </li>
                <li>
                  Every message identifies the sender and the company, and contains a simple way to opt out. Opt-out
                  requests are applied immediately and permanently, across all our domains.
                </li>
                <li>We strictly limit the daily volume sent from each mailbox.</li>
                <li>
                  No affiliate, partner, reseller or third party is allowed to promote everlease using unsolicited
                  email. Any breach ends the partnership.
                </li>
                <li>
                  Our outreach complies with French and European rules on B2B prospecting (GDPR, legitimate interest,
                  CNIL guidance).
                </li>
              </ul>
              <p className="mk-article__p">To report an abuse or to stop receiving messages: <Contact /></p>
              <p className="mk-article__p">Last updated: November 2026</p>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
