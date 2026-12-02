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
