import { test, expect } from '@playwright/test'
import { matchPieceKind, MCP_PIECE_KINDS, mimeFromName, yearArg } from '../../lib/mcp/piece-match'
import { emailClientPieceRequested } from '../../lib/email'

test.describe('MCP : pièce nommée en clair', () => {
  test('code, libellé, alias et phrase', () => {
    expect(matchPieceKind('liasse')).toBe('liasse')
    expect(matchPieceKind('dernière liasse fiscale')).toBe('liasse')
    expect(matchPieceKind('Liasse fiscale 2025')).toBe('liasse')
    expect(matchPieceKind('KBIS')).toBe('kbis')
    expect(matchPieceKind('le kbis')).toBe('kbis')
    expect(matchPieceKind('relevés bancaires')).toBe('releves')
    expect(matchPieceKind('situation comptable')).toBe('situation')
    expect(matchPieceKind('plan_financement')).toBe('plan_financement')
    expect(matchPieceKind('facture d’origine')).toBe('facture_origine')
    expect(matchPieceKind('autre')).toBe('autre')
  })

  test('les pièces du contrat et l’inconnu sont refusés', () => {
    expect(matchPieceKind('rib')).toBeNull()
    expect(matchPieceKind('identite')).toBeNull()
    expect(MCP_PIECE_KINDS).not.toContain('rib')
    expect(matchPieceKind('bon de commande')).toBeNull()
    expect(matchPieceKind('')).toBeNull()
  })

  test('type de fichier et exercice', () => {
    expect(mimeFromName('liasse-2025.PDF')).toBe('application/pdf')
    expect(mimeFromName('kbis.jpeg')).toBe('image/jpeg')
    expect(mimeFromName('scan.png')).toBe('image/png')
    expect(mimeFromName('comptes.xlsx')).toBeNull()
    expect(yearArg(2025)).toBe(2025)
    expect(yearArg('2024')).toBe(2024)
    expect(yearArg('25')).toBeNull()
  })
})

test.describe('Email « une pièce de plus »', () => {
  test('pièce, motif et lien vers le dossier', () => {
    const e = emailClientPieceRequested({ to: 'c@x.fr', pieceLabel: 'Liasse fiscale 2025', hint: 'Exercice 2025', reason: 'Le financeur veut vos derniers comptes.', assetLabel: 'un four', link: 'https://www.everlease.fr/invitation/abc' })
    expect(e.template).toBe('piece_demandee')
    expect(e.subject).toContain('Liasse fiscale 2025')
    expect(e.html).toContain('Le financeur veut vos derniers comptes.')
    expect(e.html).toContain('https://www.everlease.fr/invitation/abc')
    expect(e.html).not.toMatch(/Grenke|Corhofi|Leasecom/)
  })
})
