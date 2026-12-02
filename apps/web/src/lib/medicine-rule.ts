/**
 * 0228 · The "Instructions" column of the official medicine list, read as the list's own legend
 * writes it (sheet "LEGEND TO INSTRUCTIONS" of the RHIA list):
 *   - a code names who may prescribe (IM, PED, D, GYN, SPEC…), several joined by "or";
 *   - HU: a medicine for hospital use;
 *   - M, or "& M" after other codes: the insurer's medical adviser wants a written reason;
 *   - AC: a cancer medicine, approved by the insurer's medical adviser before it is given.
 * The database reads it the same way (rx_rule_read): keep the two alike.
 */

/** Other spellings of a code in the list. */
const ALIAS: Record<string, string> = {
  'DENTAL SURGEON': 'DT',
  GYNEC: 'GYN',
  SURGEON: 'SURG',
  ORTHO: 'ORTH',
  CARDIO: 'CARDIOL',
  MOTIVATION: 'M',
}

/** The prescribers the legend explains (their words are prices.meds.ref.who.<code>). */
const WHO = new Set([
  'DT',
  'PED',
  'IM',
  'SPEC',
  'D',
  'GYN',
  'UROL',
  'OPHT',
  'OCO',
  'PSYCH',
  'NEUROL',
  'ONCO',
  'ENT',
  'SURG',
  'CARDIOL',
  'NEPHRO',
  'ORTH',
  'ALLERGOL',
])

export interface MedicineRule {
  /** Who may prescribe: codes of the legend (a code it does not explain stays as written). */
  who: string[]
  /** HU: for hospital use. */
  hospital: boolean
  /** M: the insurer's medical adviser wants a written reason. */
  note: boolean
  /** AC: a cancer medicine, approved by the insurer's medical adviser first. */
  approval: boolean
}

/** An instruction in its parts. */
export function readMedicineRule(rule: string): MedicineRule {
  const codes = [
    ...new Set(
      rule
        .trim()
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .split(/\s+OR\s+|\s+AND\s+|\s*&\s*|\s*\/\s*|\s*,\s*/)
        .map((c) => c.trim())
        .filter(Boolean)
        .map((c) => ALIAS[c] ?? c),
    ),
  ]
  return {
    who: codes.filter((c) => c !== 'HU' && c !== 'M' && c !== 'AC'),
    hospital: codes.includes('HU'),
    note: codes.includes('M'),
    approval: codes.includes('AC'),
  }
}

/**
 * The instruction in plain words, the code kept in brackets: "PED & M" → "Prescribed only by a
 * children's doctor (paediatrician); the insurer's medical adviser asks for a written reason
 * (PED & M)". A code the legend does not explain stays as it is.
 */
export function medicineRuleText(
  rule: string,
  t: (k: string, o?: Record<string, unknown>) => string,
) {
  const code = rule.trim().replace(/\s+/g, ' ')
  const r = readMedicineRule(code)
  const parts: string[] = []
  if (r.who.some((c) => WHO.has(c))) {
    const who = r.who
      .map((c) => (WHO.has(c) ? t(`prices.meds.ref.who.${c}`) : c))
      .filter((w, i, all) => all.indexOf(w) === i)
      .join(` ${t('prices.meds.ref.whoOr')} `)
    parts.push(t('prices.meds.ref.part.by', { who }))
  }
  if (r.hospital) parts.push(t('prices.meds.ref.part.hospital'))
  if (r.approval) parts.push(t('prices.meds.ref.part.approval'))
  if (r.note) parts.push(t('prices.meds.ref.part.note'))
  if (parts.length === 0) return t('prices.meds.ref.rule', { rule: code })
  const text = parts.join('; ')
  return t('prices.meds.ref.ruleAll', {
    text: text.charAt(0).toUpperCase() + text.slice(1),
    code,
  })
}

/** How each prescriber of the legend is recognised in a specialty as written on a profile. */
const SPECIALTY: Record<string, RegExp> = {
  DT: /(dent|stomato|orthodon|amenyo)/,
  PED: /(paediat|pediat|pédiat|child|enfant)/,
  IM: /(internal|interne|internist)/,
  D: /derma/,
  GYN: /(gyn|obst)/,
  UROL: /urolog/,
  OPHT: /(ophtal|ophthal|eye|ocul)/,
  OCO: /(ophtal|ophthal|eye|ocul)/,
  PSYCH: /(psychiat|psycholog)/,
  NEUROL: /neuro/,
  ONCO: /(onco|cancer)/,
  ENT: /(\bent\b|\borl\b|otorhin|oto-rhino)/,
  SURG: /(surg|chirurg)/,
  CARDIOL: /cardio/,
  NEPHRO: /nephro/,
  ORTH: /orthop/,
  ALLERGOL: /allerg/,
  SPEC: /./,
}

/**
 * Does the prescriber's specialty fit the instruction? null: it names no specialist the legend
 * explains (or there is none); true / false otherwise. The same reading as the database's
 * rx_rule_ok, so that the doctor sees before saving what the database says after.
 */
export function medicineRuleFits(rule: string, specialty: string | null | undefined) {
  const known = readMedicineRule(rule).who.filter((c) => SPECIALTY[c])
  if (known.length === 0) return null
  const s = (specialty ?? '').toLowerCase()
  return known.some(
    (c) =>
      (SPECIALTY[c]?.test(s) ?? false) &&
      // a "specialist" is anyone whose specialty is not general practice
      (c !== 'SPEC' || !/(general|g[ée]n[ée]ral|\bgp\b|family|famille)/.test(s)) &&
      // an eye doctor is not an eye clinical officer (the list names the officer apart: OCO)
      (c !== 'OPHT' || !/officer/.test(s)),
  )
}

/**
 * What the doctor is told when the medicine is chosen (0230):
 *   'mismatch' the instruction names specialists and the prescriber is none of them;
 *   'ask'      hospital use, an approval first or a written reason (the prescriber fits, or
 *              nobody is named);
 *   'fits'     it names specialists and the prescriber is one: nothing more is asked;
 *   null       no instruction, or one the legend does not explain.
 */
export function medicineRuleNotice(rule: string | null | undefined, specialty?: string | null) {
  if (!rule?.trim()) return null
  const r = readMedicineRule(rule)
  const fits = medicineRuleFits(rule, specialty)
  if (fits === false) return 'mismatch' as const
  if (r.hospital || r.approval || r.note) return 'ask' as const
  return fits === true ? ('fits' as const) : null
}

/**
 * The official list's instruction for a medicine chosen in a picker (null: none, or the list
 * is not read yet). `value` is a clinic medicine's id, or "ref:" / "list:" + the code of a
 * medicine of the official list or of an uploaded list; all are found by their code.
 */
export function pickedMedicineRule(
  value: string,
  items: readonly { id: string; code: string }[],
  refs: readonly { code: string; rule: string | null }[],
): string | null {
  if (!value) return null
  const code = value.startsWith('ref:')
    ? value.slice(4)
    : value.startsWith('list:')
      ? value.slice(5)
      : items.find((it) => it.id === value)?.code
  return (code && refs.find((r) => r.code === code)?.rule?.trim()) || null
}
