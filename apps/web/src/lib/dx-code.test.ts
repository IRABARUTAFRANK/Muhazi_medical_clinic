import { describe, expect, it } from 'vitest'
import { cleanCode, dxCodeLabel, dxSystem, isHivIcd11, loadIcd10, sentenceCase } from './dx-code'

describe('the code of a diagnosis (0218)', () => {
  it('an ICD-10 code is a letter and two digits; an ICD-11 code has a letter in second place', () => {
    expect(dxSystem('A01')).toBe('icd10')
    expect(dxSystem('b50.9')).toBe('icd10')
    expect(dxSystem('1F40')).toBe('icd11')
    expect(dxSystem('CA40.0')).toBe('icd11')
    expect(dxSystem('XN109')).toBe('icd11')
    expect(dxSystem('DA63.Z/XA9780&XK8G')).toBe('icd11')
    expect(dxSystem('')).toBeNull()
    expect(dxSystem(null)).toBeNull()
    expect(dxSystem('malaria')).toBeNull()
  })

  it('a code is kept in capitals without spaces, and shown with its classification', () => {
    expect(cleanCode(' a01.0 ')).toBe('A01.0')
    expect(dxCodeLabel('a01.0')).toBe('ICD-10 A01.0')
    expect(dxCodeLabel('1f40')).toBe('ICD-11 1F40')
    expect(dxCodeLabel('')).toBeNull()
  })

  it('HIV is coded with ICD-10: the ICD-11 HIV codes are told apart', () => {
    expect(isHivIcd11('1C62.Z')).toBe(true)
    expect(isHivIcd11('1c60')).toBe(true)
    expect(isHivIcd11('1C63')).toBe(false)
    expect(isHivIcd11('B20')).toBe(false)
  })

  it('a description in capitals becomes the start of the doctor’s words', () => {
    expect(sentenceCase('TYPHOID FEVER')).toBe('Typhoid fever')
    expect(sentenceCase('PARATYPHOID FEVER, UNSPECIFIED')).toBe('Paratyphoid fever, unspecified')
    expect(sentenceCase('HIV DISEASE RESULTING IN KAPOSI’S SARCOMA')).toBe(
      'HIV disease resulting in Kaposi’s sarcoma',
    )
    expect(sentenceCase('GIARDIASIS [LAMBLIASIS]')).toBe('Giardiasis [lambliasis]')
    expect(sentenceCase('46,XX TRUE HERMAPHRODITE')).toBe('46,XX true hermaphrodite')
    expect(sentenceCase('DIABETES MELLITUS TYPE II')).toBe('Diabetes mellitus type II')
  })

  it('the Rwanda ICD-10 list: 6,518 codes in order, each with its words and its chapter', async () => {
    const list = await loadIcd10()
    expect(list).toHaveLength(6518)
    expect(list[0]).toEqual({
      code: 'A00.0',
      text: 'CHOLERA DUE TO VIBRIO CHOLERAE 01, BIOVAR CHOLERAE',
      chapter: 'Infectious and parasitic diseases',
    })
    expect(list.every((x) => dxSystem(x.code) === 'icd10' && x.text && x.chapter)).toBe(true)
    expect(new Set(list.map((x) => x.code)).size).toBe(list.length)
    expect(list.every((x, i) => i === 0 || list[i - 1]!.code < x.code)).toBe(true)
    // the stand-ins of the printed list are put back: no "_" for a comma, no "`" for an apostrophe
    expect(list.some((x) => /[_`^]/.test(x.text))).toBe(false)
    expect(list.find((x) => x.code === 'B54')?.text).toBe('UNSPECIFIED MALARIA')
    expect(list.find((x) => x.code === 'I10')?.chapter).toBe('Diseases of the circulatory system')
  })
})
