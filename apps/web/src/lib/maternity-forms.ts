/*
 * 0265 + 0266 + 0267 · What each maternity form asks, as one list: the pregnancy followed, an
 * antenatal contact, the admission for birth, a line of the labour, the birth, a baby, a round
 * after the birth, the check before leaving and a visit after birth. The screens, the summaries
 * and the printed papers all read these lists (components/maternity/mat-fields.tsx), so a part
 * added here is asked, shown and printed everywhere.
 *
 * The parts come from the Ministry of Health's National Neonatal Care Protocol (2020), its
 * newborn and its pregnancy, delivery and after-birth transfer forms (2019) and the WHO
 * recommendations on antenatal, intrapartum and postnatal care. Nothing is required except what
 * the database needs (when and how the baby was born; how someone leaves).
 *
 * Words: `maternity.f.<key>` for a part, `maternity.o.<set>.<option>` for an answer (the set is
 * the part's key unless `set` names a shared one), `maternity.s.<id>` for a section's title,
 * `maternity.units.<unit>` for a unit.
 */
export type MatKind =
  | 'text'
  | 'area'
  | 'number'
  | 'choice'
  | 'ticks'
  | 'yn'
  | 'date'
  | 'datetime'
  /** One of the clinic's staff (the birth attendant). */
  | 'staff'
export type MatUnit = 'kg' | 'g' | 'cm' | 'mmHg' | 'perMin' | 'per10' | 'ml' | 'gdl' | 'c' | 'weeks'

export interface MatField {
  key: string
  kind: MatKind
  options?: readonly string[]
  /** A shared set of answers (maternity.o.<set>.*). */
  set?: string
  /** The answers are shown as written (a blood group, a station). */
  raw?: boolean
  unit?: MatUnit
  wide?: boolean
  required?: boolean
}
export interface MatSection {
  /** '' = no title (a short form). */
  id: string
  fields: MatField[]
}
export type MatFormId =
  | 'pregnancy'
  | 'contact'
  | 'admission'
  | 'labour'
  | 'delivery'
  | 'newborn'
  | 'roundMother'
  | 'roundBaby'
  | 'leavingMother'
  | 'leavingBaby'
  | 'visitMother'
  | 'visitBaby'

/** What a form holds while it is typed, and what is kept: words, or the ticks of a list. */
export type MatValue = string | string[]
export type MatValues = Record<string, MatValue>

const RESULT = ['negative', 'positive', 'unknown'] as const
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
const PRESENTATION = ['cephalic', 'breech', 'transverse', 'notYet'] as const
const LEFT = ['home', 'transferred', 'died'] as const
const FEEDING = ['breast', 'poor', 'none'] as const
const CORD = ['clean', 'bleeding', 'red'] as const
const BLEEDING = ['normal', 'heavy'] as const
const UTERUS = ['firm', 'soft'] as const
const FP = ['counselled', 'methodGiven', 'declined'] as const
const BABY_DANGER = [
  'notFeeding',
  'convulsions',
  'fastBreathing',
  'chestIndrawing',
  'lowTemp',
  'fever',
  'noMovement',
  'jaundice',
] as const
const MOTHER_DANGER = [
  'heavyBleeding',
  'fever',
  'headache',
  'convulsions',
  'breathless',
  'calfPain',
] as const

const n = (key: string, unit?: MatUnit): MatField => ({ key, kind: 'number', unit })
const yn = (key: string): MatField => ({ key, kind: 'yn' })
const pick = (key: string, options: readonly string[], o: Partial<MatField> = {}): MatField => ({
  key,
  kind: 'choice',
  options,
  ...o,
})
const ticks = (key: string, options: readonly string[], set?: string): MatField => ({
  key,
  kind: 'ticks',
  options,
  set,
  wide: true,
})
const NOTES: MatField = { key: 'notes', kind: 'area', wide: true }
const AT: MatField = { key: 'at', kind: 'datetime' }
const BP: MatField[] = [n('bpSys', 'mmHg'), n('bpDia', 'mmHg')]
const tests = (): MatField[] => [
  pick('bloodGroup', BLOOD, { raw: true }),
  pick('hiv', RESULT, { set: 'result' }),
  pick('syphilis', RESULT, { set: 'result' }),
  pick('hepB', RESULT, { set: 'result' }),
]

export const MAT_FORMS: Record<MatFormId, MatSection[]> = {
  // ---------------------------------------------------------------- the pregnancy followed
  pregnancy: [
    {
      id: 'dates',
      fields: [
        { key: 'lmp', kind: 'date' },
        { key: 'edd', kind: 'date' },
      ],
    },
    {
      id: 'history',
      fields: [
        n('gravida'),
        n('parity'),
        n('living'),
        n('abortions'),
        n('stillbirths'),
        n('caesareans'),
      ],
    },
    { id: 'tests', fields: tests() },
    {
      id: 'risks',
      fields: [
        ticks('risks', [
          'prevCaesarean',
          'hypertension',
          'diabetes',
          'twins',
          'anaemia',
          'ageUnder18',
          'ageOver35',
          'prevStillbirth',
          'prevBleeding',
          'other',
        ]),
        NOTES,
      ],
    },
  ],
  // ---------------------------------------------------------------- an antenatal contact
  contact: [
    {
      id: '',
      fields: [
        AT,
        n('weeks', 'weeks'),
        n('weight', 'kg'),
        ...BP,
        n('fundalHeight', 'cm'),
        n('fhr', 'perMin'),
        pick('presentation', PRESENTATION),
        yn('movements'),
        yn('oedema'),
        pick('urineProtein', ['negative', 'trace', 'plus1', 'plus2', 'plus3']),
        n('hb', 'gdl'),
        ticks('given', ['ironFolic', 'tetanus', 'deworming', 'net']),
        ticks('dangerSigns', [
          'bleeding',
          'headache',
          'blurredVision',
          'fever',
          'noMovements',
          'waterLoss',
          'convulsions',
          'swelling',
        ]),
        NOTES,
        { key: 'nextOn', kind: 'date' },
      ],
    },
  ],
  // ---------------------------------------------------------------- the admission for birth
  admission: [
    {
      id: 'arrival',
      fields: [
        { key: 'admittedAt', kind: 'datetime' },
        n('weeks', 'weeks'),
        n('gravida'),
        n('parity'),
        n('ancCount'),
        { key: 'labourStart', kind: 'datetime' },
        pick('membranes', ['intact', 'ruptured']),
        { key: 'rupturedAt', kind: 'datetime' },
        pick('fluid', ['clear', 'meconium', 'blood', 'foul']),
      ],
    },
    {
      id: 'exam',
      fields: [
        ...BP,
        n('pulse', 'perMin'),
        n('temp', 'c'),
        n('fundalHeight', 'cm'),
        pick('presentation', PRESENTATION),
        n('fhr', 'perMin'),
        n('dilation', 'cm'),
      ],
    },
    { id: 'tests', fields: tests() },
    {
      id: 'risks',
      fields: [
        ticks(
          'admissionRisks',
          [
            'prevCaesarean',
            'hypertension',
            'bleeding',
            'preterm',
            'twins',
            'prolongedRupture',
            'fever',
            'anaemia',
            'other',
          ],
          'admissionRisks',
        ),
        NOTES,
      ],
    },
  ],
  // ---------------------------------------------------------------- a line of the labour
  labour: [
    {
      id: '',
      fields: [
        AT,
        n('dilation', 'cm'),
        pick('descent', ['5/5', '4/5', '3/5', '2/5', '1/5', '0/5'], { raw: true }),
        n('contractions', 'per10'),
        pick('contractionLength', ['under20', 's20to40', 'over40']),
        n('fhr', 'perMin'),
        pick('labourFluid', ['intact', 'clear', 'meconium', 'blood', 'absent']),
        pick('moulding', ['none', 'plus1', 'plus2', 'plus3']),
        n('pulse', 'perMin'),
        ...BP,
        n('temp', 'c'),
        { key: 'urine', kind: 'text' },
        { key: 'oxytocin', kind: 'text' },
        { key: 'medicines', kind: 'text', wide: true },
        NOTES,
      ],
    },
  ],
  // ---------------------------------------------------------------- the birth
  delivery: [
    {
      id: 'birth',
      fields: [
        { key: 'deliveredAt', kind: 'datetime', required: true },
        pick('mode', ['svd', 'vacuum', 'forceps', 'breech', 'cs_planned', 'cs_emergency'], {
          required: true,
        }),
        { key: 'csReason', kind: 'text', wide: true },
        { key: 'attendantId', kind: 'staff' },
        { key: 'assistant', kind: 'text' },
      ],
    },
    {
      id: 'after',
      fields: [
        yn('oxytocinGiven'),
        pick('placenta', ['complete', 'incomplete', 'manual']),
        n('bloodLossMl', 'ml'),
        pick('perineum', ['intact', 'tear1', 'tear2', 'tear3', 'tear4', 'episiotomy']),
        yn('repaired'),
        ticks('complications', [
          'pph',
          'eclampsia',
          'obstructed',
          'rupture',
          'retainedPlacenta',
          'infection',
        ]),
        pick('motherCondition', ['good', 'watched', 'critical']),
        NOTES,
      ],
    },
    {
      id: 'father',
      fields: [
        { key: 'fatherName', kind: 'text' },
        { key: 'fatherId', kind: 'text' },
        { key: 'fatherPhone', kind: 'text' },
        { key: 'motherNationality', kind: 'text' },
        { key: 'fatherNationality', kind: 'text' },
      ],
    },
  ],
  // ---------------------------------------------------------------- a baby
  newborn: [
    {
      id: 'baby',
      fields: [
        { key: 'bornAt', kind: 'datetime' },
        pick('outcome', ['alive', 'stillborn_fresh', 'stillborn_macerated'], { required: true }),
        pick('sex', ['female', 'male', 'unknown'], { required: true }),
        { key: 'childName', kind: 'text', wide: true },
        n('weightG', 'g'),
        n('lengthCm', 'cm'),
        n('headCm', 'cm'),
        n('apgar1'),
        n('apgar5'),
        n('apgar10'),
      ],
    },
    {
      id: 'firstCare',
      fields: [
        yn('criedAtOnce'),
        ticks('resuscitation', [
          'stimulation',
          'suction',
          'ventilation',
          'oxygen',
          'compressions',
          'adrenaline',
        ]),
        yn('skinToSkin'),
        pick('cordClamp', ['under1', 'm1to3', 'over3']),
        yn('breastfedHour'),
        yn('vitaminK'),
        yn('eyeOintment'),
        yn('nameBand'),
        { key: 'malformation', kind: 'text', wide: true },
      ],
    },
    {
      id: 'vaccines',
      fields: [
        ticks('vaccines', ['bcg', 'polio0', 'hepB0']),
        { key: 'vaccineLots', kind: 'text', wide: true },
        NOTES,
      ],
    },
  ],
  // ---------------------------------------------------------------- after the birth
  roundMother: [
    {
      id: '',
      fields: [
        AT,
        ...BP,
        n('pulse', 'perMin'),
        n('temp', 'c'),
        pick('uterus', UTERUS),
        pick('bleeding', BLEEDING),
        yn('passedUrine'),
        pick('breastfeeding', ['well', 'difficulty']),
        ticks('motherDanger', MOTHER_DANGER),
        NOTES,
      ],
    },
  ],
  roundBaby: [
    {
      id: '',
      fields: [
        AT,
        n('temp', 'c'),
        n('breathing', 'perMin'),
        n('pulse', 'perMin'),
        pick('colour', ['pink', 'pale', 'blue', 'yellow']),
        pick('feeding', FEEDING),
        pick('cord', CORD),
        yn('passedUrine'),
        yn('passedStool'),
        ticks('babyDanger', BABY_DANGER),
        NOTES,
      ],
    },
  ],
  leavingMother: [
    {
      id: '',
      fields: [
        AT,
        pick('leftAs', LEFT, { required: true }),
        ...BP,
        n('temp', 'c'),
        pick('uterus', UTERUS),
        pick('bleeding', BLEEDING),
        pick('familyPlanning', FP),
        { key: 'medicines', kind: 'text', wide: true },
        ticks('counselled', ['dangerSigns', 'breastfeeding', 'hygiene', 'nutrition', 'visits']),
        { key: 'nextVisitOn', kind: 'date' },
        { key: 'deathCause', kind: 'text', wide: true },
        NOTES,
      ],
    },
  ],
  leavingBaby: [
    {
      id: '',
      fields: [
        AT,
        pick('leftAs', LEFT, { required: true }),
        n('weightG', 'g'),
        n('temp', 'c'),
        pick('feeding', FEEDING),
        pick('cord', CORD),
        ticks('babyCounselled', [
          'breastfeeding',
          'cordCare',
          'warmth',
          'dangerSigns',
          'vaccines',
          'registration',
        ]),
        { key: 'nextVisitOn', kind: 'date' },
        { key: 'deathCause', kind: 'text', wide: true },
        NOTES,
      ],
    },
  ],
  visitMother: [
    {
      id: '',
      fields: [
        AT,
        pick('visitNo', ['1', '2', '3'], { required: true }),
        ...BP,
        n('temp', 'c'),
        pick('uterus', UTERUS),
        pick('bleeding', BLEEDING),
        pick('breasts', ['normal', 'engorged', 'infected']),
        pick('wound', ['none', 'healing', 'infected']),
        pick('mood', ['well', 'low']),
        pick('familyPlanning', FP),
        ticks('motherDanger', MOTHER_DANGER),
        NOTES,
      ],
    },
  ],
  visitBaby: [
    {
      id: '',
      fields: [
        AT,
        pick('visitNo', ['1', '2', '3'], { required: true }),
        n('weightG', 'g'),
        n('temp', 'c'),
        n('breathing', 'perMin'),
        pick('feeding', FEEDING),
        pick('cord', CORD),
        yn('jaundice'),
        yn('vaccinesUpToDate'),
        ticks('babyDanger', BABY_DANGER),
        NOTES,
      ],
    },
  ],
}

export const matFields = (form: MatFormId): MatField[] => MAT_FORMS[form].flatMap((s) => s.fields)

/** Is this answer filled in? */
export const matFilled = (v: unknown): boolean =>
  Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== ''

/** What was typed, ready to be kept: words trimmed, empty answers left out. */
export function cleanMat(values: MatValues): MatValues {
  const out: MatValues = {}
  for (const [k, v] of Object.entries(values)) {
    if (!matFilled(v)) continue
    out[k] = Array.isArray(v) ? v : String(v).trim()
  }
  return out
}

/** What is kept, back into a form (numbers and true/false of an older record as words). */
export function toMatValues(details: Record<string, unknown> | null | undefined): MatValues {
  const out: MatValues = {}
  for (const [k, v] of Object.entries(details ?? {})) {
    if (v === null || v === undefined) continue
    if (Array.isArray(v)) out[k] = v.map(String)
    else if (typeof v === 'boolean') out[k] = v ? 'yes' : 'no'
    else out[k] = String(v)
  }
  return out
}

type T = (key: string, o?: Record<string, unknown>) => string

/** The name of a part, with its unit. */
export const matLabel = (t: T, f: MatField): string =>
  f.unit
    ? `${t(`maternity.f.${f.key}`)} (${t(`maternity.units.${f.unit}`)})`
    : t(`maternity.f.${f.key}`)

/** A typed day (2026-12-09 or 2026-12-09T11:48) as it is read here: 09/12/2026 11:48. */
const dayWords = (s: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(s)
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}` : ''}` : s
}

/** One answer as words (a choice, yes/no, ticks, a date as it is read here). '' when not filled in. */
export function matWords(t: T, f: MatField, v: unknown, staff?: (id: string) => string): string {
  if (!matFilled(v)) return ''
  const word = (o: string) => (f.raw ? o : t(`maternity.o.${f.set ?? f.key}.${o}`))
  if (f.kind === 'ticks') return (Array.isArray(v) ? v : [String(v)]).map(word).join(', ')
  const s = String(v)
  if (f.kind === 'yn') return t(`maternity.o.yn.${s === 'true' ? 'yes' : s === 'false' ? 'no' : s}`)
  if (f.kind === 'choice') return (f.options ?? []).includes(s) ? word(s) : s
  if (f.kind === 'staff') return staff ? staff(s) : ''
  if (f.kind === 'datetime' || f.kind === 'date') return dayWords(s)
  return s
}

/** The filled-in parts of a form as label / words pairs, in the form's order. */
export function matLines(
  t: T,
  form: MatFormId,
  values: Record<string, unknown> | null | undefined,
  skip: readonly string[] = [],
): [string, string][] {
  const v = values ?? {}
  const said = (key: string) => (matFilled(v[key]) ? String(v[key]) : '–')
  return matFields(form)
    .filter(
      (f) =>
        !skip.includes(f.key) &&
        f.kind !== 'staff' &&
        // the two figures of a blood pressure are read as one: 118/76
        f.key !== 'bpDia' &&
        (matFilled(v[f.key]) || (f.key === 'bpSys' && matFilled(v.bpDia))),
    )
    .map((f): [string, string] =>
      f.key === 'bpSys'
        ? [
            `${t('maternity.col.bp')} (${t('maternity.units.mmHg')})`,
            `${said('bpSys')}/${said('bpDia')}`,
          ]
        : [matLabel(t, f), matWords(t, f, v[f.key])],
    )
}

/** Every key that is a list of ticks (the database keeps those as lists). */
export const MAT_TICK_KEYS: ReadonlySet<string> = new Set(
  (Object.keys(MAT_FORMS) as MatFormId[])
    .flatMap(matFields)
    .filter((f) => f.kind === 'ticks')
    .map((f) => f.key),
)
