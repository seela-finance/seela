import { redirect } from 'next/navigation'
import Link from 'next/link'
import TopActions from '@/components/TopActions'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadPartnerContext } from '@/lib/partner-store'
import QuickRequestForm from './QuickRequestForm'

// Demande rapide du distributeur : le SIREN de son client et le montant, comme sur les portails des loueurs.
export default async function QuickRequestPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/auth')
  const partner = await loadPartnerContext(createAdminClient(), user.id)
  if (!partner?.partnerEnabled) redirect('/app/dashboard')

  return (
    <div>
      <div className="h-12 flex items-center px-4 sm:px-6 border-b whitespace-nowrap overflow-hidden" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
        <Link href="/app/partenaire" className="text-sm" style={{ color: 'var(--ink-3)' }}>Mes clients</Link>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="mx-1.5"><path d="M4 2l4 4-4 4" stroke="var(--line-strong)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="text-sm font-medium" style={{ color: 'var(--ink)' }}>Demande rapide</span>
        <TopActions />
      </div>
      <div className="px-4 sm:px-8 py-6 sm:py-8 max-w-xl">
        <h1 className="ev-display mb-1" style={{ fontSize: 24, color: 'var(--ink)' }}>Demande rapide</h1>
        <p className="text-sm mb-6" style={{ color: 'var(--ink-3)', lineHeight: 1.6 }}>
          Le SIREN de votre client et le montant suffisent. Notre équipe vérifie le dossier, puis contacte votre client
          pour les pièces ou une offre. Vous avez le devis ? <Link href="/app/nouveau" className="underline" style={{ color: 'var(--ink)' }}>Déposez-le plutôt</Link>, les lignes sont lues pour vous.
        </p>
        <QuickRequestForm partnerSiren={partner.companySiren} />
      </div>
    </div>
  )
}
