import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { SECTORS } from '../../lib/seo/sectors'
import { hasSectorPhoto, type SectorPhotoKind } from '../../lib/seo/sector-photos'

const KINDS: SectorPhotoKind[] = ['hero', 'equipement', 'ambiance']

test('la liste des photos de secteurs colle aux fichiers de public/secteurs', () => {
  for (const s of SECTORS) {
    for (const kind of KINDS) {
      const file = path.join(process.cwd(), 'public', 'secteurs', `${s.slug}-${kind}.jpg`)
      expect(hasSectorPhoto(s.slug), `${s.slug}-${kind}.jpg`).toBe(fs.existsSync(file))
    }
  }
})
