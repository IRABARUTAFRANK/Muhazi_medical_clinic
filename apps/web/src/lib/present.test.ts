import { describe, expect, it } from 'vitest'
import { said } from './present'

describe('0280 · what was typed only to fill a box is not an answer', () => {
  it('reads letters x and signs alone as nothing said', () => {
    for (const s of [
      'XXxxxxx',
      'xx',
      'X',
      ' xxx xxx ',
      '---',
      '–',
      '...',
      '…',
      '?',
      '??',
      'x-x',
      '/',
      '()',
    ])
      expect(said(s), s).toBeNull()
  })

  it('reads “not applicable” and a number of zeros as nothing said', () => {
    for (const s of ['N/A', 'n/a', 'NA', 'n.a.', '0000000000', '000 000 000', '0'])
      expect(said(s), s).toBeNull()
  })

  it('reads nothing as nothing said', () => {
    expect(said('')).toBeNull()
    expect(said('   ')).toBeNull()
    expect(said(null)).toBeNull()
    expect(said(undefined)).toBeNull()
  })

  it('keeps a real answer as typed, without the spaces around it', () => {
    expect(said(' Uwase Claire ')).toBe('Uwase Claire')
    expect(said('Xavier')).toBe('Xavier')
    expect(said('Max')).toBe('Max')
    expect(said('Nana')).toBe('Nana')
    expect(said('0788123456')).toBe('0788123456')
    expect(said('+250 788 000 001')).toBe('+250 788 000 001')
    expect(said('Kabeza')).toBe('Kabeza')
    expect(said('A-12')).toBe('A-12')
    expect(said(62)).toBe('62')
    expect(said('None')).toBe('None')
  })
})
