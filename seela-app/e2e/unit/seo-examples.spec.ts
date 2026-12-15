import { test, expect } from '@playwright/test'
import { SECTORS } from '../../lib/seo/sectors'
import { METIERS } from '../../lib/seo/metiers'
import { exampleFigures } from '../../lib/seo/examples'

// Les exemples chiffrés des pages secteurs et métiers doivent tomber sur le
// même loyer que le simulateur : un visiteur qui clique « Simuler » retrouve
// le même chiffre.
test('les exemples des pages secteurs et métiers suivent le simulateur', () => {
  const examples = [...SECTORS.flatMap((s) => s.examples), ...METIERS.map((m) => m.example)]
  expect(examples.length).toBeGreaterThan(20)
  for (const ex of examples) {
    const fig = exampleFigures(ex)
    expect(fig, ex.label).not.toBeNull()
    expect(ex.monthly.replace(/\s/g, ' '), ex.label).toBe(`≈ ${fig!.monthlyLabel} €`)
  }
})
