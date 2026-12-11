import { resources } from '@mmc/shared/i18n'
import { describe, expect, it } from 'vitest'
import { DISABILITY_KINDS, disabilityWords, formatDisability, parseDisability } from './disability'

const sayIn = (lang: 'en' | 'fr' | 'rw') => (key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (o, k) => (o as Record<string, unknown> | undefined)?.[k],
      resources[lang].translation,
    ) as string
const t = sayIn('en')

describe('a disability chosen from the list (0277)', () => {
  it('keeps the answer as a text the forms already hold, and reads it back', () => {
    expect(formatDisability({ has: '', kind: '', note: '' })).toBe('')
    expect(formatDisability({ has: 'no', kind: '', note: 'ignored' })).toBe('none')
    expect(formatDisability({ has: 'yes', kind: '', note: '' })).toBe('yes')
    expect(formatDisability({ has: 'yes', kind: 'visual', note: '' })).toBe('visual')
    expect(formatDisability({ has: 'yes', kind: 'physical', note: ' uses a\nwheelchair ' })).toBe(
      'physical: uses a wheelchair',
    )
    for (const text of [
      '',
      'none',
      'yes',
      'hearing',
      'physical: uses a wheelchair',
      'other: albinism',
    ])
      expect(formatDisability(parseDisability(text))).toBe(text)
  })

  it('reads words typed before the list as a disability said in words', () => {
    expect(parseDisability('Uses a wheelchair')).toEqual({
      has: 'yes',
      kind: 'other',
      note: 'Uses a wheelchair',
    })
    expect(disabilityWords(t, 'Uses a wheelchair')).toBe('Uses a wheelchair')
    expect(disabilityWords(t, 'Hard of hearing: left ear')).toBe('Hard of hearing: left ear')
    expect(parseDisability('None').has).toBe('no')
  })

  it('says the answer in the reader’s language', () => {
    expect(disabilityWords(t, '')).toBeNull()
    expect(disabilityWords(t, null)).toBeNull()
    expect(disabilityWords(t, 'none')).toBe('None')
    expect(disabilityWords(t, 'yes')).toBe('Yes')
    expect(disabilityWords(t, 'visual')).toBe('Seeing')
    expect(disabilityWords(t, 'physical: uses a wheelchair')).toBe(
      'Moving or walking: uses a wheelchair',
    )
    expect(disabilityWords(t, 'other: albinism')).toBe('albinism')
    expect(disabilityWords(t, 'other')).toBe('Other')
    expect(disabilityWords(sayIn('fr'), 'hearing')).toBe('Auditif')
    for (const lang of ['en', 'fr', 'rw'] as const)
      for (const k of DISABILITY_KINDS) expect(sayIn(lang)(`disability.kinds.${k}`), k).toBeTruthy()
  })
})
