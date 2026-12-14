'use client'

// Navigation commune (landing, Solutions, Secteurs, Distributeurs), design
// system v2 « Aurore ». À gauche, près de la marque : deux entrées, Solutions
// et Secteurs. Chacune ouvre au survol (ou au focus clavier) un méga-menu
// pleine largeur : colonnes à kicker + sous-titre, lignes picto / titre /
// description, et à droite une carte « à la une » posée sur une scène en
// dégradé. À droite de la barre : « Se connecter », le bouton contour
// « Distributeurs » et le bouton encre. Burger sous 800px, avec les mêmes
// rubriques en accordéon.
// Les panneaux restent dans le DOM (masqués) : leurs liens sont de vrais
// <Link> crawlables, ce qui sert le maillage SEO.
import React from 'react'
import Link from 'next/link'
import Brand from '@/components/landing/Brand'
import { BtnGauge } from '@/components/landing/Gauge'
import { IconArrowRight, IconCheckSm, IconChevron, IconPdf, IconStore, IconUser } from '@/components/landing/icons'
import { GUIDE_LINKS, METIER_LINKS, SECTOR_LINKS, SOLUTION_LINKS, type MenuLink } from './navMenu'
import { createClient } from '@/lib/supabase/client'

type MenuKey = 'solutions' | 'secteurs'

function MegaItem({ link, onNavigate }: { link: MenuLink; onNavigate: () => void }) {
  return (
    <Link className="mega__item" href={link.href} onClick={onNavigate}>
      {link.icon && <span className="mega__ic" aria-hidden="true">{link.icon}</span>}
      <span className="mega__txt">
        <span className="mega__t">{link.label}</span>
        {link.desc && <span className="mega__d">{link.desc}</span>}
      </span>
    </Link>
  )
}

function MegaCol({ kicker, sub, children, wide }: { kicker: string; sub: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`mega__col${wide ? ' mega__col--wide' : ''}`}>
      <div className="mega__head">
        <div className="kicker">{kicker}</div>
        <p className="mega__sub">{sub}</p>
      </div>
      {children}
    </div>
  )
}

export default function MarketingNav() {
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [open, setOpen] = React.useState<MenuKey | null>(null)
  const [userEmail, setUserEmail] = React.useState<string | null>(null)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  // Session lue côté client pour que les pages restent statiques
  // (aucune lecture de cookie côté serveur).
  React.useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => setUserEmail(data.user?.email ?? null))
  }, [])

  // Échap ferme le méga-menu.
  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const enter = (key: MenuKey) => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setOpen(key)
  }
  const keep = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }
  const leave = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setOpen(null), 140)
  }
  const close = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setOpen(null)
  }
  // Le focus quitte le panneau et son déclencheur : on ferme.
  const blurWithin = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null
    if (!next || !(e.currentTarget as Node).contains(next)) leave()
  }

  const closeMenu = () => setMenuOpen(false)

  const trigger = (key: MenuKey, href: string, label: string) => (
    <div className="mk-nav__item" onMouseEnter={() => enter(key)} onMouseLeave={leave} onFocus={() => enter(key)} onBlur={blurWithin}>
      <Link href={href} className={`mega__trigger${open === key ? ' is-open' : ''}`} aria-expanded={open === key} aria-controls={`mega-${key}`} onClick={close}>
        {label}
        <IconChevron size={14} className="mega__chev" />
      </Link>
    </div>
  )

  return (
    <nav className={`nav${open ? ' nav--mega' : ''}`} aria-label="Navigation principale">
      <div className="wrap">
        <div className="nav__in">
          <Brand />

          <div className="nav__links">
            {trigger('solutions', '/solutions', 'Solutions')}
            {trigger('secteurs', '/secteurs', 'Secteurs')}
          </div>

          <div className="nav__cta">
            {!userEmail && <Link className="login" href="/auth">Se connecter</Link>}
            <Link className="btn btn--ghost btn--sm nav__dist" href="/distributeurs"><IconStore size={14} />Distributeurs</Link>
            {userEmail ? (
              <Link className="lp-user" href="/app/dashboard">
                <span className="lp-user__avatar"><IconUser size={15} /></span>
                <span>
                  <span className="lp-user__action">Ouvrir l&apos;application <IconArrowRight size={13} /></span>
                  <span className="lp-user__email" style={{ display: 'block' }}>{userEmail}</span>
                </span>
              </Link>
            ) : (
              <Link className="btn btn--ink btn--sm" href="/simulateur-location-financiere"><BtnGauge />Estimer mon financement</Link>
            )}
          </div>

          <button className="burger" type="button" aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              {menuOpen
                ? <path d="M5 5l12 12M17 5L5 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                : <path d="M3 6h16M3 11h16M3 16h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
            </svg>
          </button>
        </div>

        {menuOpen && (
          <div className="mnav">
            <details className="mnav__group">
              <summary>Solutions <IconChevron size={16} /></summary>
              <div className="mnav__sub">
                <Link href="/solutions" onClick={closeMenu}>Tous les financements</Link>
                {SOLUTION_LINKS.map((l) => <Link key={l.href} href={l.href} onClick={closeMenu}>{l.label}</Link>)}
                {GUIDE_LINKS.filter((l) => l.href !== '/solutions').map((l) => <Link key={l.href} href={l.href} onClick={closeMenu}>{l.label}</Link>)}
              </div>
            </details>
            <details className="mnav__group">
              <summary>Secteurs <IconChevron size={16} /></summary>
              <div className="mnav__sub">
                <Link href="/secteurs" onClick={closeMenu}>Tous les secteurs</Link>
                {SECTOR_LINKS.map((l) => <Link key={l.href} href={l.href} onClick={closeMenu}>{l.label}</Link>)}
                <Link href="/metiers" onClick={closeMenu}>Tous les métiers</Link>
              </div>
            </details>
            {!userEmail && <Link href="/auth" onClick={closeMenu}>Se connecter</Link>}
            <Link className="btn btn--ghost" href="/distributeurs" onClick={closeMenu}><IconStore size={14} />Distributeurs</Link>
            {userEmail ? (
              <Link className="btn btn--ink" href="/app/dashboard" onClick={closeMenu}>Ouvrir l&apos;application</Link>
            ) : (
              <Link className="btn btn--ink" href="/simulateur-location-financiere" onClick={closeMenu}>Estimer mon financement</Link>
            )}
          </div>
        )}
      </div>

      {/* ---------- Méga-menu Solutions ---------- */}
      <div
        id="mega-solutions"
        className={`mega${open === 'solutions' ? ' is-open' : ''}`}
        onMouseEnter={keep}
        onMouseLeave={leave}
        onFocus={keep}
        onBlur={blurWithin}
      >
        <div className="wrap">
          <div className="mega__card">
            <div className="mega__cols">
              <MegaCol kicker="Formules" sub="Cinq façons de louer ou de financer un équipement">
                {SOLUTION_LINKS.map((l) => <MegaItem key={l.href} link={l} onNavigate={close} />)}
              </MegaCol>
              <MegaCol kicker="Outils" sub="Pour choisir la formule adaptée à votre projet">
                {GUIDE_LINKS.map((l) => <MegaItem key={l.href} link={l} onNavigate={close} />)}
              </MegaCol>
            </div>
            <aside className="mega__feat">
              <Link href="/auth" className="mega__featlink" onClick={close}>
                <div className="stage stage--hero mega__stage" aria-hidden="true">
                  <div className="hm-card float mega__float">
                    <div className="hm-file">
                      <span className="hm-tile"><IconPdf size={18} /></span>
                      <span>
                        <span className="hm-file__n" style={{ display: 'block' }}>devis-equipement.pdf</span>
                        <span className="hm-file__s">Exemple</span>
                      </span>
                    </div>
                    <div className="mega__checks">
                      <span><IconCheckSm size={14} />Lu par l&apos;IA</span>
                      <span><IconCheckSm size={14} />Relu par notre équipe</span>
                    </div>
                  </div>
                </div>
                <span className="mega__feattitle">Déposer un devis <span className="mega__go"><IconArrowRight size={13} /></span></span>
                <span className="mega__featdesc">L&apos;IA lit votre devis, notre équipe relit et présente le dossier aux financeurs adaptés. Rappel sous 24 h ouvrées.</span>
              </Link>
            </aside>
          </div>
        </div>
      </div>

      {/* ---------- Méga-menu Secteurs ---------- */}
      <div
        id="mega-secteurs"
        className={`mega${open === 'secteurs' ? ' is-open' : ''}`}
        onMouseEnter={keep}
        onMouseLeave={leave}
        onFocus={keep}
        onBlur={blurWithin}
      >
        <div className="wrap">
          <div className="mega__card">
            <div className="mega__cols">
              <MegaCol kicker="Secteurs" sub="Le financement adapté à votre activité" wide>
                <div className="mega__grid">
                  {SECTOR_LINKS.map((l) => <MegaItem key={l.href} link={l} onNavigate={close} />)}
                </div>
                <Link className="mega__all" href="/secteurs" onClick={close}>Tous les secteurs <IconArrowRight size={13} /></Link>
              </MegaCol>
              <MegaCol kicker="Métiers" sub="Des pages dédiées à votre métier">
                <div className="mega__list">
                  {METIER_LINKS.map((l) => (
                    <Link key={l.href} className="mega__row" href={l.href} onClick={close}>{l.label}</Link>
                  ))}
                </div>
                <Link className="mega__all" href="/metiers" onClick={close}>Tous les métiers <IconArrowRight size={13} /></Link>
              </MegaCol>
            </div>
            <aside className="mega__feat">
              <Link href="/distributeurs" className="mega__featlink" onClick={close}>
                <div className="stage stage--soft mega__stage" aria-hidden="true">
                  <div className="hm-card float mega__float">
                    <div className="hm-file">
                      <span className="hm-tile"><IconStore size={18} /></span>
                      <span>
                        <span className="hm-file__n" style={{ display: 'block' }}>Devis transmis par vos commerciaux</span>
                        <span className="hm-file__s">Exemple</span>
                      </span>
                    </div>
                    <div className="mega__checks">
                      <span><IconCheckSm size={14} />Dossier monté par notre équipe</span>
                    </div>
                  </div>
                </div>
                <span className="mega__feattitle">Vous êtes distributeur ? <span className="mega__go"><IconArrowRight size={13} /></span></span>
                <span className="mega__featdesc">Vos commerciaux transmettent le devis, notre équipe monte le dossier et le présente aux financeurs adaptés.</span>
              </Link>
            </aside>
          </div>
        </div>
      </div>
    </nav>
  )
}
