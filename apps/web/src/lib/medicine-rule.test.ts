import { describe, expect, it } from 'vitest'
import { resources } from '@mmc/shared/i18n'
import { medicineRuleText, readMedicineRule } from './medicine-rule'

/** The English words, with their {{values}} filled in. */
const t = (key: string, o: Record<string, unknown> = {}) => {
  const text = key
    .split('.')
    .reduce<unknown>((at, k) => (at as Record<string, unknown>)?.[k], resources.en.translation)
  if (typeof text !== 'string') throw new Error(`no words for ${key}`)
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(o[k] ?? ''))
}

describe('the instructions of the official medicine list', () => {
  it('reads who may prescribe, hospital use, a written reason and an approval', () => {
    expect(readMedicineRule('PED & M')).toEqual({
      who: ['PED'],
      hospital: false,
      note: true,
      approval: false,
    })
    expect(readMedicineRule('HU & M')).toEqual({
      who: [],
      hospital: true,
      note: true,
      approval: false,
    })
    expect(readMedicineRule('AC')).toEqual({
      who: [],
      hospital: false,
      note: false,
      approval: true,
    })
    expect(readMedicineRule('GYN or UROL or ONCO & M').who).toEqual(['GYN', 'UROL', 'ONCO'])
    expect(readMedicineRule('IM and Motivation')).toMatchObject({ who: ['IM'], note: true })
  })

  it('folds the other spellings of a code', () => {
    expect(readMedicineRule('DT or DENTAL SURGEON').who).toEqual(['DT'])
    expect(readMedicineRule('GYNEC').who).toEqual(['GYN'])
    expect(readMedicineRule('AC or ORTHO')).toMatchObject({ who: ['ORTH'], approval: true })
    expect(readMedicineRule('SPEC/PED').who).toEqual(['SPEC', 'PED'])
  })

  it('writes the instruction in plain words, the code kept in brackets', () => {
    expect(medicineRuleText('IM or PED', t)).toMatch(
      /^Prescribed only by an internal medicine specialist or a children.s doctor \(paediatrician\) \(IM or PED\)$/,
    )
    expect(medicineRuleText('HU', t)).toBe('For hospital use (HU)')
    expect(medicineRuleText('PED & M', t)).toMatch(
      /^Prescribed only by a children.s doctor \(paediatrician\); the insurer.s medical adviser asks for a written reason \(PED & M\)$/,
    )
    expect(medicineRuleText('HU & SPEC', t)).toMatch(
      /^Prescribed only by a medical specialist; for hospital use \(HU & SPEC\)$/,
    )
    // a cancer medicine restricts nobody: it asks for an approval
    expect(medicineRuleText('AC', t)).toMatch(/^A cancer medicine: .*approve it first.* \(AC\)$/)
    expect(medicineRuleText('AC', t)).not.toMatch(/oncologist/)
    expect(medicineRuleText('OPHT or OCO', t)).toMatch(/eye clinical officer/)
  })

  it('leaves a code the legend does not explain as it is', () => {
    expect(medicineRuleText('XYZ', t)).toBe('Who may prescribe it (RHIA): XYZ')
  })
})
