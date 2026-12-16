import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { afterConfirmPath, callbackErrorPath, emailLinkType, safeNext } from '@/lib/auth-redirect'
import { loadAccount, onboardingDone } from '@/lib/account'

// Retour du lien de confirmation d'email, du lien de connexion ou de Google : ouvre la session,
// puis onboarding ou tableau de bord.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  // Lien de connexion au modèle « token_hash » : valable dans n'importe quel navigateur
  const tokenHash = searchParams.get('token_hash')
  const linkType = emailLinkType(searchParams.get('type'))
  // Inscription depuis le lien d'invitation d'un partenaire, ou lien de mot de passe oublié : retour au lien
  const next = safeNext(searchParams.get('next'))

  if (code || (tokenHash && linkType)) {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() { return cookieStore.getAll() },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          },
        },
      }
    )
    const { data, error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: linkType! })
    if (!error && data.user) {
      if (next) return NextResponse.redirect(`${origin}${next}`)
      return NextResponse.redirect(`${origin}${afterConfirmPath(onboardingDone(await loadAccount(supabase, data.user.id)))}`)
    }
  }

  // Lien expiré ou ouvert dans un autre navigateur : l'email peut être confirmé quand même (message sur /auth) ;
  // pour un mot de passe oublié, retour à la demande d'un nouveau lien ; Google annulé : message dédié
  return NextResponse.redirect(`${origin}${callbackErrorPath(next, searchParams.get('via'))}`)
}
