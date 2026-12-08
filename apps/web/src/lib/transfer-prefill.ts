import { stageOf, type VisitClinical } from '@/lib/api/patients'

/**
 * 0260 · What the visit already knows, said as a transfer form says it (Frank, 2026-12-08: "for
 * those fields like diagnosis that we already have in the clinic autofill them and the doctor may
 * change the diagnosis on the form or write another or change the diagnosis in all the ones that
 * were confirmed").
 *
 * - the confirmed diagnoses of the visit, one per line, the main one first; never a possible one;
 * - the tests asked, each with its conclusion, or said to be awaited;
 * - the medicines prescribed and what the ward gave;
 * - the complaint, its history and the examination.
 *
 * It starts the form; the writer changes every part freely.
 */
export interface VisitKnows {
  /** Every confirmed diagnosis as its line, the main one first (the ticks on the form). */
  diagnoses: string[]
  /** The same lines as one text. */
  diagnosis: string
  findings: string
  tests: string
  treatment: string
}

type TFn = (key: string, vars?: Record<string, unknown>) => string

const MAX = 2000
/** A text cut at a line's end so that it fits the form's part. */
export const clipLines = (lines: string[], max = MAX): string => {
  let out = ''
  for (const line of lines) {
    const next = out ? `${out}\n${line}` : line
    if (next.length > max) return out || line.slice(0, max)
    out = next
  }
  return out
}
const oneLine = (s: string | null | undefined, max = 240): string => {
  const flat = (s ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

export function visitKnows(c: VisitClinical | null | undefined, t: TFn): VisitKnows {
  const confirmed = (c?.diagnoses ?? []).filter((d) => !d.removedAt && stageOf(d) === 'definitive')
  const diagnoses = [
    ...confirmed.filter((d) => d.type === 'primary'),
    ...confirmed.filter((d) => d.type !== 'primary'),
  ]
    .map((d) => `${d.text.trim()}${d.icd10 ? ` (${d.icd10})` : ''}`)
    .filter((line, i, all) => line && all.indexOf(line) === i)

  const tests = (c?.orders ?? [])
    .filter((o) => o.status !== 'cancelled')
    .map((o) => {
      const said = oneLine(o.result?.impression) || oneLine(o.result?.findings)
      return `${o.test}: ${said || t('transferFill.awaited')}`
    })

  const medicines = (c?.prescriptions ?? [])
    .filter((p) => !p.cancelledAt)
    .map((p) =>
      [
        [p.item, p.dose, p.route, p.frequency].filter(Boolean).join(' '),
        p.days ? t('transferFill.days', { count: p.days }) : '',
        p.supply === 'outside' ? t('transferFill.outside') : '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
  const given = (c?.extras ?? []).map(
    (x) => `${x.description}${x.quantity > 1 ? ` × ${x.quantity}` : ''}`,
  )

  const s = c?.sections ?? {}
  const findings = [s.complaint?.text, s.hpi?.text, s.exam?.text]
    .map((x) => (x ?? '').trim())
    .filter(Boolean)

  return {
    diagnoses,
    diagnosis: clipLines(diagnoses),
    findings: clipLines(findings),
    tests: clipLines(tests),
    treatment: clipLines([...medicines, ...given]),
  }
}

/** The lines of a diagnosis text, as they are compared with the ticks. */
const linesOf = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** Is this confirmed diagnosis written on the form (as one of its lines)? */
export const dxOnForm = (text: string, line: string): boolean =>
  linesOf(text).some((l) => l.toLowerCase() === line.trim().toLowerCase())

/** The form's diagnosis with this confirmed diagnosis put on, or taken off. */
export function toggleDx(text: string, line: string): string {
  const key = line.trim().toLowerCase()
  if (dxOnForm(text, line))
    return linesOf(text)
      .filter((l) => l.toLowerCase() !== key)
      .join('\n')
  return clipLines([...linesOf(text), line.trim()])
}
