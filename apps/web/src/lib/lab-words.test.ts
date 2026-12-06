import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'
import catalogue from '../../../../supabase/lab-catalogue/catalogue.json'
import { labFold } from '@/lib/lab-catalogue'
import { labWordKey, labWordsOf } from '@/lib/lab-words'
import fr from '@/lib/lab-words/fr.json'
import rw from '@/lib/lab-words/rw.json'

/* 0242 · The laboratory's words in French and Kinyarwanda: how a phrase the database keeps in
 * English is shown, and that the two word files have every phrase of the directory. */

const FLAGS: Record<string, string> = {
  'labRes.flag.L': 'Bas',
  'labRes.flag.H': 'Élevé',
  'labRes.flag.LL': 'Critique bas',
  'labRes.flag.HH': 'Critique élevé',
  'labRes.flag.A': 'Anormal',
  'labRes.words.allNormal': 'Toutes les valeurs sont dans les limites normales.',
  'labRes.words.critical': 'CRITIQUE :',
  'labRes.words.outside': 'Hors des valeurs normales :',
}
const t = ((key: string) => FLAGS[key] ?? key) as unknown as TFunction
const dict: Record<string, string> = Object.fromEntries(
  (
    [
      ['Colour', 'Couleur'],
      ['Yellow', 'Jaune'],
      ['Appearance', 'Aspect'],
      ['Clear', 'Limpide'],
      ['Haemoglobin', 'Hémoglobine'],
      ['Glucose (fasting, plasma)', 'Glucose (à jeun, plasma)'],
      ['Potassium', 'Potassium'],
      ['Malaria rapid test', 'Test rapide du paludisme'],
    ] as const
  ).map(([a, b]) => [labWordKey(a), b]),
)
dict[`~${labWordKey(labFold('MALARIA RAPID TEST'))}`] = labWordKey('Malaria rapid test')
dict[`~${labWordKey(labFold('TDR'))}`] = labWordKey('Malaria rapid test')
const w = labWordsOf('fr', dict, t)

describe('the laboratory words in another language (0242)', () => {
  it('says a phrase of the directory, and leaves a phrase it does not have', () => {
    expect(w('Yellow')).toBe('Jaune')
    expect(w('  Yellow ')).toBe('Jaune')
    expect(w('Typed by the laboratory')).toBe('Typed by the laboratory')
    expect(w(null)).toBe('')
  })

  it('takes the record’s own French name first', () => {
    expect(w.name('Colour', 'Coloration')).toBe('Coloration')
    expect(w.name('Colour', null)).toBe('Couleur')
    expect(labWordsOf('rw', dict, t).name('Colour', 'Coloration')).toBe('Couleur')
  })

  it('names a test of the clinic’s lists by the exam it is', () => {
    expect(w.test('MALARIA RAPID TEST')).toBe('Test rapide du paludisme')
    expect(w.test('Tdr')).toBe('Test rapide du paludisme')
    expect(w.test('CONSULTATION')).toBe('CONSULTATION')
  })

  it('reads a result written in words line by line', () => {
    expect(
      w.text('Colour: Yellow  [abnormal]\nAppearance: Clear\nHaemoglobin: 9.1 g/dL  [low]'),
    ).toBe('Couleur: Jaune  [Anormal]\nAspect: Limpide\nHémoglobine: 9.1 g/dL  [Bas]')
    // a line the laboratory typed itself stays as typed
    expect(w.text('Seen under the microscope: many cocci')).toBe(
      'Seen under the microscope: many cocci',
    )
  })

  it('reads the conclusion the database wrote', () => {
    expect(w.impression('All values within normal limits.')).toBe(
      'Toutes les valeurs sont dans les limites normales.',
    )
    expect(w.impression('Outside normal: Colour (abnormal), Haemoglobin (low).')).toBe(
      'Hors des valeurs normales : Couleur (Anormal), Hémoglobine (Bas).',
    )
    // a name with a comma and brackets of its own
    expect(w.impression('Outside normal: Glucose (fasting, plasma) (high).')).toBe(
      'Hors des valeurs normales : Glucose (à jeun, plasma) (Élevé).',
    )
    expect(
      w.impression('CRITICAL: Potassium 6.8 mmol/L. Outside normal: Haemoglobin (low). Repeat.'),
    ).toBe(
      'CRITIQUE : Potassium 6.8 mmol/L. Hors des valeurs normales : Hémoglobine (Bas). Repeat.',
    )
    expect(w.impression('All values within normal limits. Sample slightly haemolysed.')).toBe(
      'Toutes les valeurs sont dans les limites normales. Sample slightly haemolysed.',
    )
    // what the laboratory wrote itself; one phrase of the directory is said as that phrase
    expect(w.impression('Positive for P. falciparum')).toBe('Positive for P. falciparum')
    expect(w.impression('Yellow')).toBe('Jaune')
    expect(w.text('Clear')).toBe('Limpide')
  })

  it('shows English as it is', () => {
    const e = labWordsOf('en', null, t)
    expect(e('Yellow')).toBe('Yellow')
    expect(e.text('Colour: Yellow  [abnormal]')).toBe('Colour: Yellow  [abnormal]')
    expect(e.impression('Outside normal: Colour (abnormal).')).toBe(
      'Outside normal: Colour (abnormal).',
    )
  })
})

interface Finding {
  name: string
  options?: string[] | null
  normalOptions?: string[] | null
  hint?: string | null
  rangeNote?: string | null
  ranges?: { note?: string | null }[] | null
}
interface Exam {
  name: string
  specimen?: string | null
  method?: string | null
  conclusion?: string | null
  parameters: Finding[]
}

describe('the two word files (0242)', () => {
  const { exams, profiles } = catalogue as unknown as {
    exams: Exam[]
    profiles: { name: string }[]
  }
  /** Every phrase of the directory a screen shows (the research notes are not shown). */
  const phrases = new Set<string>()
  const add = (s: string | null | undefined) => {
    if (s && s.trim()) phrases.add(s.trim())
  }
  for (const p of profiles) add(p.name)
  for (const e of exams) {
    add(e.name)
    add(e.specimen)
    add(e.method)
    add(e.conclusion)
    for (const f of e.parameters) {
      add(f.name)
      add(f.hint)
      add(f.rangeNote)
      for (const o of f.options ?? []) add(o)
      for (const r of f.ranges ?? []) add(r.note)
    }
  }

  it('gives two phrases two keys', () => {
    const seen = new Map<string, string>()
    for (const p of phrases) {
      const k = labWordKey(p)
      expect(seen.get(k) ?? p, `${p} / ${seen.get(k)}`).toBe(p)
      seen.set(k, p)
    }
  })

  for (const [lang, file] of [
    ['fr', fr],
    ['rw', rw],
  ] as const) {
    it(`${lang}: every phrase of the directory is there`, () => {
      const d = file as Record<string, string>
      const missing = [...phrases].filter((p) => !d[labWordKey(p)]?.trim())
      expect(missing.slice(0, 10)).toEqual([])
    })
  }
})
