/**
 * Comptes de l'environnement de démo (scripts/demo-seed.mts) : un jeu par personne, pour que deux démos ne se mélangent pas.
 * Sociétés fictives, SIREN en 990… (hors des plages attribuées, donc jamais celui d'une vraie société).
 */
export const DEMO_PEOPLE = {
  louis: { index: 1, name: 'Louis', adminRole: 'admin' },
  sumer: { index: 2, name: 'Sumer', adminRole: 'commercial' },
  lorenzo: { index: 3, name: 'Lorenzo', adminRole: 'commercial' },
} as const
export type DemoPerson = keyof typeof DEMO_PEOPLE

export type DemoCompany = {
  name: string; siren: string; creationYear: number; naf: string; address: string; sector: string
  revenue?: number; result?: number
}
export type DemoAccount = {
  role: 'distributeur' | 'client' | 'invite' | 'admin'
  label: string
  email: string
  firstName: string; lastName: string; jobTitle: string
  company: DemoCompany | null
  /** Distributeur : la société qu'il a apportée sans qu'elle ait encore de compte */
  prospect?: DemoCompany & { email: string; contactName: string }
  adminName?: string
  adminRole?: string
}

/** SIREN fictif du jeu : 990, la personne, le rôle, puis des zéros. */
export const demoSiren = (index: number, slot: number) => `990${index}${slot}0000`

export const demoEmail = (person: DemoPerson, role: string) => `${person}.${role}@demo.everlease.fr`

export function demoAccounts(person: DemoPerson): Record<DemoAccount['role'], DemoAccount> {
  const { index, name, adminRole } = DEMO_PEOPLE[person]
  return {
    distributeur: {
      role: 'distributeur', label: 'Distributeur', email: demoEmail(person, 'distributeur'),
      firstName: 'Claire', lastName: 'Morel', jobTitle: 'Responsable commerciale',
      company: { name: 'Horeca Équipement Démo', siren: demoSiren(index, 1), creationYear: 2011, naf: '46.69B', address: '12 rue des Artisans, 69007 Lyon', sector: 'Distribution d’équipements CHR' },
      prospect: {
        name: 'Restaurant Démo Le Comptoir', siren: demoSiren(index, 4), creationYear: 2017, naf: '56.10A', address: '3 place du Marché, 69002 Lyon', sector: 'Restauration traditionnelle',
        email: demoEmail(person, 'restaurant'), contactName: 'Julien Garnier',
      },
    },
    client: {
      role: 'client', label: 'Client (boulangerie)', email: demoEmail(person, 'client'),
      firstName: 'Sophie', lastName: 'Lambert', jobTitle: 'Gérante',
      company: { name: 'Boulangerie Démo du Port', siren: demoSiren(index, 2), creationYear: 2014, naf: '10.71C', address: '8 quai du Port, 13002 Marseille', sector: 'Boulangerie-pâtisserie', revenue: 820_000, result: 64_000 },
    },
    invite: {
      role: 'invite', label: 'Client à inviter (brasserie)', email: demoEmail(person, 'brasserie'),
      firstName: 'Marc', lastName: 'Dupuis', jobTitle: 'Gérant',
      company: { name: 'Brasserie Démo des Halles', siren: demoSiren(index, 3), creationYear: 2016, naf: '56.30Z', address: '21 rue des Halles, 75001 Paris', sector: 'Débit de boissons', revenue: 1_150_000, result: 72_000 },
    },
    admin: {
      role: 'admin', label: `Équipe everlease (${adminRole})`, email: demoEmail(person, 'equipe'),
      firstName: name, lastName: 'Démo', jobTitle: 'Équipe everlease', company: null,
      adminName: `${name} (démo)`, adminRole,
    },
  }
}
