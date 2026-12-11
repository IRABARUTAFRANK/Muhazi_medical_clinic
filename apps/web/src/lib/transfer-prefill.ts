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
 *
 * 0269 · Frank, 2026-12-10: "he must be the one to choose the vital signs to be included in the
 * transfer form and the tests and exams", and the treatment "must be taken from the treatment
 * plan given and we choose whether they must be included or not, or if he will write his own".
 * So each of these parts is also given line by line (the ticks under its box), and the treatment
 * now reads the whole of step 6: the plan written, the orders to the nurses, the prescriptions
 * and what the ward added.
 */
export interface VisitKnows {
  /** Every confirmed diagnosis as its line, the main one first (the ticks on the form). */
  diagnoses: string[]
  /**
   * 0277 · The possible diagnoses still open, each marked as possible: offered on the internal
   * transfer form (a patient is often passed on before the diagnosis is confirmed), never put on
   * a form by themselves.
   */
  possible: string[]
  /** The same lines as one text. */
  diagnosis: string
  findings: string
  tests: string
  treatment: string
  /** 0269 · the same, line by line: what the ticks under the boxes offer. */
  testLines: string[]
  treatmentLines: string[]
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
  // 0277: the possible diagnoses still open (step 3): not removed, not left "not confirmed", and
  // not the ones a confirmed diagnosis came from. Each says that it is only possible.
  const cameFrom = new Set(confirmed.map((d) => d.differentialId).filter(Boolean))
  const possible = (c?.diagnoses ?? [])
    .filter(
      (d) =>
        !d.removedAt && stageOf(d) === 'differential' && !d.notConfirmedAt && !cameFrom.has(d.id),
    )
    .map((d) => `${d.text.trim()}${d.icd10 ? ` (${d.icd10})` : ''}`)
    .filter((line, i, all) => line && all.indexOf(line) === i && !diagnoses.includes(line))
    .map((dx) => t('transferFill.possibleMark', { dx }))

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
  // 0269: the orders to the nurses (a medicine given here, an act, a task written in words)
  const orders = (c?.nurseOrders ?? [])
    .filter((o) => o.status !== 'cancelled')
    .map((o) =>
      oneLine(
        [
          [o.text || o.item || o.service, o.dose, o.route, o.frequency].filter(Boolean).join(' '),
          o.kind === 'act' && o.quantity > 1 ? `× ${o.quantity}` : '',
        ]
          .filter(Boolean)
          .join(' '),
      ),
    )
  // what the ward added by itself (what an order asked for is said by the order)
  const given = (c?.extras ?? [])
    .filter((x) => !(x.ordered && orders.length > 0))
    .map((x) => `${x.description}${x.quantity > 1 ? ` × ${x.quantity}` : ''}`)

  const s = c?.sections ?? {}
  // 0269: the plan the doctor wrote at step 6, line by line
  const plan = (s.plan?.text ?? '').split('\n').map((l) => oneLine(l))
  const treatmentLines = [...medicines, ...orders, ...given, ...plan].filter(
    (line, i, all) => line && all.findIndex((x) => x.toLowerCase() === line.toLowerCase()) === i,
  )
  const testLines = tests.filter((line, i, all) => all.indexOf(line) === i)
  const findings = [s.complaint?.text, s.hpi?.text, s.exam?.text]
    .map((x) => (x ?? '').trim())
    .filter(Boolean)

  return {
    diagnoses,
    possible,
    diagnosis: clipLines(diagnoses),
    findings: clipLines(findings),
    tests: clipLines(testLines),
    treatment: clipLines(treatmentLines),
    testLines,
    treatmentLines,
  }
}

/**
 * 0269 · How a box keeps its pieces: one per line, or (the vital signs) one after the other with
 * a dot between them.
 */
export type PickMode = 'lines' | 'dots'

const piecesOf = (text: string, mode: PickMode = 'lines') =>
  text
    .split(mode === 'dots' ? /\n|\s+·\s+/ : '\n')
    .map((l) => l.trim())
    .filter(Boolean)
const joined = (pieces: string[], mode: PickMode) =>
  mode === 'dots' ? pieces.join(' · ').slice(0, MAX) : clipLines(pieces)

/** Is this piece of the visit written in the box? */
export const pickOn = (text: string, piece: string, mode: PickMode = 'lines'): boolean =>
  piecesOf(text, mode).some((l) => l.toLowerCase() === piece.trim().toLowerCase())

/** The box with this piece put on (at the end), or taken off; what else is written stays. */
export function togglePick(text: string, piece: string, mode: PickMode = 'lines'): string {
  const key = piece.trim().toLowerCase()
  if (pickOn(text, piece, mode))
    return joined(
      piecesOf(text, mode).filter((l) => l.toLowerCase() !== key),
      mode,
    )
  return joined([...piecesOf(text, mode), piece.trim()], mode)
}

/** Every piece of the visit put on, or all of them taken off; what was written by hand stays. */
export function setPicks(
  text: string,
  pieces: readonly string[],
  on: boolean,
  mode: PickMode = 'lines',
): string {
  const keys = new Set(pieces.map((p) => p.trim().toLowerCase()))
  const own = piecesOf(text, mode).filter((l) => !keys.has(l.toLowerCase()))
  return joined(on ? [...pieces.map((p) => p.trim()).filter(Boolean), ...own] : own, mode)
}

/** Is this confirmed diagnosis written on the form (as one of its lines)? */
export const dxOnForm = (text: string, line: string): boolean => pickOn(text, line)

/** The form's diagnosis with this confirmed diagnosis put on, or taken off. */
export const toggleDx = (text: string, line: string): string => togglePick(text, line)
