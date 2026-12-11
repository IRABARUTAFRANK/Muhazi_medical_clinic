/**
 * 0277 · A patient's disability on a transfer form, chosen instead of typed (Frank, 2026-12-11:
 * "for the disability it has dropdown wherever it is and whenever they say yes ask them the kind
 * of disability").
 *
 * The forms keep one text (`disability`): it now holds an answer the system reads back in the
 * reader's language:
 *   ''                 not said
 *   'none'             no disability
 *   'yes'              a disability, its kind not chosen
 *   '<kind>'           one of DISABILITY_KINDS
 *   '<kind>: <words>'  the same with details ('other: <words>' = a disability written in words)
 * Words typed before this change are none of these: they are read as they were written.
 */
export const DISABILITY_KINDS = [
  'physical',
  'visual',
  'hearing',
  'speech',
  'intellectual',
  'mental',
  'multiple',
  'other',
] as const
export type DisabilityKind = (typeof DISABILITY_KINDS)[number]

export interface DisabilityAnswer {
  /** '' not said · 'no' none · 'yes' a disability. */
  has: '' | 'no' | 'yes'
  kind: DisabilityKind | ''
  /** Details in words (for 'other': the disability itself). */
  note: string
}

export const NO_DISABILITY_ANSWER: DisabilityAnswer = { has: '', kind: '', note: '' }

/** The longest text the forms keep for a disability. */
const MAX = 300

const isKind = (s: string): s is DisabilityKind =>
  (DISABILITY_KINDS as readonly string[]).includes(s)

/** What a form's text says, as the answer of the list. */
export function parseDisability(text: string | null | undefined): DisabilityAnswer {
  const s = (text ?? '').trim()
  if (!s) return NO_DISABILITY_ANSWER
  if (s.toLowerCase() === 'none') return { has: 'no', kind: '', note: '' }
  const at = s.indexOf(':')
  const head = (at < 0 ? s : s.slice(0, at)).trim().toLowerCase()
  const note = at < 0 ? '' : s.slice(at + 1).trim()
  if (head === 'yes') return { has: 'yes', kind: '', note }
  if (isKind(head)) return { has: 'yes', kind: head, note }
  // words typed before the list: a disability said in words
  return { has: 'yes', kind: 'other', note: s }
}

/** The answer of the list, as the text a form keeps. */
export function formatDisability(a: DisabilityAnswer): string {
  if (a.has === '') return ''
  if (a.has === 'no') return 'none'
  const head = a.kind || 'yes'
  const note = a.note.replace(/\s+/g, ' ').trim()
  return (note ? `${head}: ${note}` : head).slice(0, MAX)
}

type Say = (key: string, vars?: Record<string, unknown>) => string

/** The disability as people read it, in the reader's language; null when nothing was said. */
export function disabilityWords(t: Say, text: string | null | undefined): string | null {
  const s = (text ?? '').trim()
  if (!s) return null
  const a = parseDisability(s)
  if (a.has === 'no') return t('disability.none')
  if (a.kind === 'other' || a.kind === '') {
    if (a.note) return a.kind === '' ? `${t('disability.yes')}: ${a.note}` : a.note
    return t(a.kind === '' ? 'disability.yes' : 'disability.kinds.other')
  }
  const kind = t(`disability.kinds.${a.kind}`)
  return a.note ? `${kind}: ${a.note}` : kind
}
