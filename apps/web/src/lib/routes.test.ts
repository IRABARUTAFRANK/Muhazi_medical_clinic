import { resources } from '@mmc/shared/i18n'
import { describe, expect, it } from 'vitest'
import { ROUTES, routeCode, routeLabel, routeMeaning, routeVerbKey } from './routes'

const t = (key: string, o?: Record<string, unknown>) => {
  let at: unknown = resources.en.translation
  for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part]
  return typeof at === 'string' ? at : String(o?.defaultValue ?? key)
}

describe('how a medicine is given: the abbreviations (0215)', () => {
  it('the list is the abbreviations clinics use, and "other"', () => {
    expect(ROUTES).toEqual([
      'PO',
      'IV',
      'IVD',
      'IM',
      'SC',
      'ID',
      'SL',
      'PR',
      'PV',
      'INH',
      'NEB',
      'TOP',
      'OU',
      'OD',
      'OS',
      'AU',
      'AD',
      'AS',
      'NG',
      'other',
    ])
  })

  it('a route saved before 0215 is read as its abbreviation', () => {
    expect(routeCode('oral')).toBe('PO')
    expect(routeCode('topical')).toBe('TOP')
    expect(routeCode('rectal')).toBe('PR')
    expect(routeCode('inhaled')).toBe('INH')
    expect(routeCode('IV')).toBe('IV')
    expect(routeCode('other')).toBe('other')
  })

  it('the second abbreviation of a pair, and small letters, are the same route', () => {
    expect(routeCode('SubQ')).toBe('SC')
    expect(routeCode('ivi')).toBe('IVD')
    expect(routeCode('NGT')).toBe('NG')
    expect(routeCode(' po ')).toBe('PO')
  })

  it('nothing chosen is nothing; a text that is no route stays as typed', () => {
    expect(routeCode(null)).toBeNull()
    expect(routeCode('  ')).toBeNull()
    expect(routeCode('in the left knee')).toBe('in the left knee')
    expect(routeLabel(t, null)).toBe('')
  })

  it('what is shown is the abbreviation alone; "other" in words', () => {
    expect(routeLabel(t, 'oral')).toBe('PO')
    expect(routeLabel(t, 'SC')).toBe('SC')
    expect(routeLabel(t, 'other')).toBe('Other')
  })

  it('every abbreviation has its meaning in the three languages', () => {
    for (const lang of ['en', 'fr', 'rw'] as const) {
      const means = (
        resources[lang].translation as { clinical: { routeMeans: Record<string, string> } }
      ).clinical.routeMeans
      for (const r of ROUTES.filter((x) => x !== 'other'))
        expect(means[r], `${lang} ${r}`).toBeTruthy()
    }
    expect(routeMeaning(t, 'oral')).toContain('by mouth')
    expect(routeMeaning(t, 'other')).toBe('')
  })

  it('the verb of a printed direction follows the route', () => {
    expect(routeVerbKey('PO')).toBe('default')
    expect(routeVerbKey('SL')).toBe('default')
    expect(routeVerbKey('IVD')).toBe('IV')
    expect(routeVerbKey('ID')).toBe('SC')
    expect(routeVerbKey('rectal')).toBe('rectal')
    expect(routeVerbKey('PV')).toBe('rectal')
    expect(routeVerbKey('NEB')).toBe('inhale')
    expect(routeVerbKey('OS')).toBe('drops')
    expect(routeVerbKey('NG')).toBe('give')
  })
})
