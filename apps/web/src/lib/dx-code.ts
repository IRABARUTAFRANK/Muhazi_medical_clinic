/**
 * 0218: the code of a diagnosis. The doctor may attach an ICD-10 code (from the Rwanda ICD-10
 * Diagnostic Code Subset, kept with the app: data/icd10-rwanda.json, 6,518 codes) or an ICD-11
 * code (searched at WHO: lib/api/icd11) to a diagnosis, or none; the diagnosis is always also
 * its own words, which the doctor writes or changes freely.
 *
 * One value is stored (the code); which classification it belongs to is read from its shape:
 * an ICD-10 code is a letter and two digits ("A01", "B50.9"); an ICD-11 code has a letter in
 * second place ("1A00", "CA40.0", "XN109").
 */
import { useQuery } from '@tanstack/react-query'

export type DxSystem = 'icd10' | 'icd11'

const ICD10 = /^[A-Z]\d\d(\.[0-9A-Z]{1,4})?$/
/** An ICD-11 stem code, alone or in a cluster ("CA40.0", "1A00", "DA63.Z/XA9780&XK8G"). */
// (an extension code is longer: "XN109", "XA9780")
const ICD11 = /^[0-9A-Z][A-Z][0-9][0-9A-Z]{1,4}(\.[0-9A-Z]{1,3})?([&/][0-9A-Z.]{2,12})*$/

/** The code as stored: capitals, no spaces; '' when nothing was typed. */
export const cleanCode = (code: string | null | undefined) =>
  (code ?? '').toUpperCase().replace(/\s+/g, '')

/** Which classification a stored code belongs to (null: no code, or not a code of either). */
export function dxSystem(code: string | null | undefined): DxSystem | null {
  const c = cleanCode(code)
  if (!c) return null
  if (ICD10.test(c)) return 'icd10'
  if (ICD11.test(c)) return 'icd11'
  return null
}

/** "ICD-10 A01.0" / "ICD-11 1A07" for the screens (the code alone when its shape is unknown). */
export function dxCodeLabel(code: string | null | undefined): string | null {
  const c = cleanCode(code)
  if (!c) return null
  const s = dxSystem(c)
  return s === 'icd10' ? `ICD-10 ${c}` : s === 'icd11' ? `ICD-11 ${c}` : c
}

/**
 * HIV is always coded with ICD-10 (B20–B24): those codes keep the diagnosis hidden from people
 * who may not see HIV results. The ICD-11 HIV codes (1C60–1C62) are refused (the database too).
 */
export const isHivIcd11 = (code: string | null | undefined) => /^1C6[0-2]/.test(cleanCode(code))

/** Short words that stay in capitals when a description is put in sentence case. */
const KEEP = new Set([
  'HIV',
  'AIDS',
  'DNA',
  'RNA',
  'II',
  'III',
  'IV',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
  'NOS',
  'CNS',
  'ECG',
  'EEG',
  'BCG',
  'RH',
  'ABO',
  'HELLP',
  'COVID-19',
])

/**
 * The official description (printed in capitals) as the start of the doctor's own words:
 * "TYPHOID FEVER" → "Typhoid fever". Acronyms, roman numerals, words with a digit and a name
 * before ’s keep their capitals ("Kaposi’s sarcoma"); the doctor changes the rest as he wants.
 */
export function sentenceCase(text: string): string {
  const out = text
    .split(/(\s+|[()[\],/-])/)
    .map((w) => {
      if (!w || /^(\s+|[()[\],/-])$/.test(w)) return w
      // an acronym, a word with a digit, the letters of a karyotype ("46,XX")
      if (KEEP.has(w) || /\d/.test(w) || /^[XY]{1,4}$/.test(w)) return w
      const lower = w.toLowerCase()
      return /’s$/.test(lower) ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower
    })
    .join('')
  return out.charAt(0).toUpperCase() + out.slice(1)
}

export interface Icd10Entry {
  code: string
  /** As printed in the Rwanda list (capitals). */
  text: string
  /** The heading of the list the code sits under. */
  chapter: string
}

let icd10: Promise<Icd10Entry[]> | null = null
/** The Rwanda ICD-10 list, loaded once when a doctor first opens it (about 320 KB). */
export function loadIcd10(): Promise<Icd10Entry[]> {
  icd10 ??= import('@/data/icd10-rwanda.json').then((m) => {
    const data = (m.default ?? m) as { chapters: string[][]; codes: string[][] }
    const chapterOf = (code: string) => {
      const c3 = code.slice(0, 3)
      return data.chapters.find((c) => c3 >= c[0]! && c3 <= c[1]!)?.[2] ?? ''
    }
    return data.codes.map((c) => ({ code: c[0]!, text: c[1]!, chapter: chapterOf(c[0]!) }))
  })
  return icd10
}

export function useIcd10(enabled: boolean) {
  return useQuery({
    queryKey: ['icd10', 'rwanda'],
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: loadIcd10,
  })
}
