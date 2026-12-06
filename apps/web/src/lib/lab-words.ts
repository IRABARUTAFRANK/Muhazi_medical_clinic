/**
 * 0242 · The words of the Laboratory Test Directory in French and Kinyarwanda.
 *
 * The directory (the names of the exams and of their findings, the answers to choose from, the
 * sample to take, the hints, how a result is read) is kept in English in the database, and what
 * the laboratory saves stays in those English words: an answer is one of the exam's own answers,
 * whatever the language of the person who chose it. Only what is SHOWN is put in the person's
 * language, from the two word files beside this one (lab-words/fr.json, lab-words/rw.json), made
 * from the directory by scripts/lab-words.mjs and fetched the first time a laboratory word shows
 * in that language. A phrase the files do not have (a name the clinic wrote itself) shows as it is.
 *
 * The key of a phrase in the files is a short hash of its English (labWordKey), so the files do
 * not carry the English a second time.
 */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { labFold } from '@/lib/lab-catalogue'

/** FNV-1a (32 bit) of the trimmed phrase, in base 36. scripts/lab-words.mjs uses the same. */
export function labWordKey(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

type Dict = Record<string, string>
const loaders: Record<string, () => Promise<Dict>> = {
  fr: () => import('./lab-words/fr.json').then((m) => m.default as Dict),
  rw: () => import('./lab-words/rw.json').then((m) => m.default as Dict),
}
const loaded = new Map<string, Dict>()
const langOf = (language: string) => language.slice(0, 2).toLowerCase()

/** The word file of a language (null: English, or a language without one). */
export async function loadLabWords(language: string): Promise<Dict | null> {
  const lang = langOf(language)
  const load = loaders[lang]
  if (!load) return null
  const have = loaded.get(lang)
  if (have) return have
  const dict = await load()
  loaded.set(lang, dict)
  return dict
}

export interface LabWords {
  /** A phrase of the directory in the person's language (as it is when the files do not have it). */
  (text: string | null | undefined): string
  /** The name of an exam or a finding: in French the record's own French name comes first. */
  name: (name: string | null | undefined, nameFr?: string | null) => string
  /**
   * The name of a test of the clinic's lists (a service): the lists write it in English
   * ("MALARIA RAPID TEST"); in another language it is said as the exam of the directory that
   * bears this name. Bills and receipts keep the list's own name.
   */
  test: (name: string | null | undefined) => string
  /** A result the database wrote in words ("Colour: Yellow  [abnormal]"), line by line. */
  text: (text: string | null | undefined) => string
  /** The conclusion the database wrote ("Outside normal: Colour (abnormal)."). */
  impression: (text: string | null | undefined) => string
  lang: string
}

const FLAG_WORD: Record<string, string> = {
  low: 'L',
  high: 'H',
  'CRITICAL LOW': 'LL',
  'CRITICAL HIGH': 'HH',
  abnormal: 'A',
}
const FLAGS = 'low|high|CRITICAL LOW|CRITICAL HIGH|abnormal'

/** The translator of a language from its word file (English, or no file yet: every phrase as it is). */
export function labWordsOf(language: string, dict: Dict | null, t: TFunction): LabWords {
  const lang = langOf(language)
  const plain = lang === 'en' || !dict
  const w = ((s: string | null | undefined) => {
    if (!s) return ''
    if (plain) return s
    return dict[labWordKey(s.trim())] ?? s
  }) as LabWords
  w.lang = lang
  // a function's own `name` cannot be assigned: it is defined
  const nameOf: LabWords['name'] = (name, nameFr) => {
    if (!name) return ''
    if (lang === 'fr' && nameFr) return nameFr
    return w(name)
  }
  Object.defineProperty(w, 'name', { value: nameOf })
  w.test = (name) => {
    if (!name) return ''
    if (plain) return name
    const own = dict[labWordKey(name.trim())]
    if (own) return own
    // a name a list may give an exam leads to the key of the exam's name
    const exam = dict[`~${labWordKey(labFold(name))}`]
    return (exam && dict[exam]) || name
  }
  const flag = (word: string) => t(`labRes.flag.${FLAG_WORD[word] ?? 'A'}`)
  /** "Name value unit": the longest start of it that is a name of the directory is translated. */
  const named = (part: string) => {
    const words = part.split(' ')
    for (let n = words.length; n > 0; n--) {
      const head = words.slice(0, n).join(' ')
      const said = w(head)
      if (said !== head) return [said, ...words.slice(n)].join(' ')
    }
    return part
  }
  w.text = (text) => {
    if (!text) return ''
    if (plain) return text
    return text
      .split('\n')
      .map((line) => {
        // only a line the result form made: "Name: value[ unit][  [mark]]"
        const m = /^(.+?): (.+?)(?: {2}\[(low|high|CRITICAL LOW|CRITICAL HIGH|abnormal)\])?$/.exec(
          line,
        )
        // a line that is one phrase of the directory ("No growth") is said as that phrase
        if (!m) return w(line)
        const name = w(m[1]!)
        const value = w(m[2]!)
        if (name === m[1] && value === m[2] && !m[3]) return line
        return `${name}: ${value}${m[3] ? `  [${flag(m[3])}]` : ''}`
      })
      .join('\n')
  }
  w.impression = (text) => {
    if (!text) return ''
    if (plain) return text
    // a conclusion that is one phrase of the directory ("Normal")
    const whole = w(text)
    if (whole !== text) return whole
    let rest = text
    const out: string[] = []
    if (rest.startsWith('All values within normal limits.')) {
      out.push(t('labRes.words.allNormal'))
      rest = rest.slice('All values within normal limits.'.length).trimStart()
    }
    // "Outside normal: A (low), B (abnormal)." ends at the last mark of the list
    const outside = new RegExp(`Outside normal: ((?:.+? \\((?:${FLAGS})\\)(?:, )?)+)\\.`).exec(rest)
    const critical = /^CRITICAL: (.+?)\.(?= Outside normal: |$| )/.exec(rest)
    let cut = 0
    if (critical && (!outside || critical.index < outside.index)) {
      out.push(`${t('labRes.words.critical')} ${critical[1]!.split('; ').map(named).join('; ')}.`)
      cut = critical.index + critical[0].length
    }
    if (outside && outside.index >= cut - 1) {
      const list = outside[1]!.split(new RegExp(`(?<=\\((?:${FLAGS})\\)), `)).map((item) => {
        const m = new RegExp(`^(.+) \\((${FLAGS})\\)$`).exec(item)
        return m ? `${w(m[1]!)} (${flag(m[2]!)})` : item
      })
      out.push(`${t('labRes.words.outside')} ${list.join(', ')}.`)
      cut = outside.index + outside[0].length
    }
    const tail = rest.slice(cut).trim()
    if (tail) out.push(tail)
    return out.join(' ')
  }
  return w
}

/**
 * The translator for the screens: `w('Pale yellow')`, `w.name(exam.name, exam.nameFr)`,
 * `w.text(result.findings)`. Until the word file has arrived the phrases show in English.
 */
export function useLabWords(): LabWords {
  const { t, i18n } = useTranslation()
  const lang = langOf(i18n.language)
  const { data } = useQuery({
    queryKey: ['lab-words', lang],
    enabled: lang in loaders,
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: () => loadLabWords(lang),
  })
  return useMemo(
    () => labWordsOf(lang, lang in loaders ? (data ?? loaded.get(lang) ?? null) : null, t),
    [lang, data, t],
  )
}
