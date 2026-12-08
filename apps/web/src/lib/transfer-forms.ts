/**
 * 0261 · The parts that only the Ministry of Health's two special transfer forms have (Facility
 * transfer forms, 2019): the NEONATAL TRANSFER FORM and the ANC, DELIVERY AND PNC EXTERNAL
 * TRANSFER FORM. Section by section and in the forms' own order. What both share with the general
 * External Transfer Form (who refers, who receives, the reason, the diagnosis, the transport…)
 * stays in the transfer note itself.
 *
 * One list drives the screen (components/clinical/transfer-extra.tsx) and the paper
 * (lib/transfer-doc.ts). The answers are kept as typed in the note's `extra`: words, a choice's
 * key, a list of ticks. Words: transferForm.<form>.s.<section> · .f.<field> · .o.<field>.<option>.
 */
export type TransferForm = 'general' | 'neonatal' | 'maternity'
export const TRANSFER_FORMS: readonly TransferForm[] = ['general', 'neonatal', 'maternity']

export type ExtraValue = string | number | boolean | string[]
export type TransferExtra = Record<string, ExtraValue>

/**
 * text: a short line · area: some lines · number: a figure (kept as typed) · choice: one of the
 * options · ticks: any of the options · yn: yes / no · ynu: yes / no / not known ·
 * date, time, datetime: as the browser's own pickers give them.
 */
export type ExtraKind =
  'text' | 'area' | 'number' | 'choice' | 'ticks' | 'yn' | 'ynu' | 'date' | 'time' | 'datetime'

export interface ExtraField {
  key: string
  kind: ExtraKind
  options?: readonly string[]
  /** The unit said after the figure ("g", "weeks"): a word of transferForm.units. */
  unit?: string
  /** Takes the whole width of the form. */
  wide?: boolean
}
export interface ExtraSection {
  id: string
  fields: readonly ExtraField[]
}

const f = (
  key: string,
  kind: ExtraKind = 'text',
  more: Partial<Omit<ExtraField, 'key' | 'kind'>> = {},
): ExtraField => ({ key, kind, ...more })

export const NEONATAL_SECTIONS: readonly ExtraSection[] = [
  {
    id: 'baby',
    fields: [
      f('gaWeeks', 'number', { unit: 'weeks' }),
      f('birthWeight', 'number', { unit: 'g' }),
      f('currentWeight', 'number', { unit: 'g' }),
      f('ageDays', 'number', { unit: 'days' }),
      f('motherName'),
      f('motherAge', 'number', { unit: 'years' }),
      f('birthPlace', 'choice', { options: ['home', 'private', 'enRoute', 'public'] }),
    ],
  },
  {
    id: 'mother',
    fields: [
      f('motherAlive', 'ynu'),
      f('gravida', 'number'),
      f('parity', 'number'),
      f('pregnancyType', 'choice', { options: ['singleton', 'twin', 'other', 'unknown'] }),
      f('ancScreening', 'ticks', {
        options: ['toxo', 'rubella', 'syphilis', 'hepBC', 'ultrasound'],
        wide: true,
      }),
      f('ancScreeningOther'),
      f('pathologies', 'ticks', {
        options: ['anemia', 'preeclampsia', 'tb', 'diabetes', 'asthma', 'infections'],
        wide: true,
      }),
      f('pathologiesOther'),
      f('pregnancyTreatment'),
      f('bloodGroup'),
      f('hivStatus', 'choice', { options: ['eligible', 'nonEligible', 'unknown'] }),
      f('hivRegimen'),
      f('viralLoad'),
      f('cd4'),
      f('opportunistic'),
      f('tetanusDoses', 'number'),
      f('illicitDrugs'),
    ],
  },
  {
    id: 'labor',
    fields: [
      f('romAt', 'datetime'),
      f('afQuality', 'choice', { options: ['clear', 'meconium', 'unknown'] }),
      f('afQuantity', 'choice', { options: ['adequate', 'oligo', 'poly', 'unknown'] }),
      f('fever', 'choice', { options: ['prior', 'during', 'after', 'na'] }),
      f('steroidDoses', 'choice', { options: ['1', '2', '3', '4', 'unknown', 'na'] }),
      f('lastSteroidAt', 'datetime'),
      f('mgso4At', 'datetime'),
      f('deliveryMode', 'choice', { options: ['svd', 'vacuum', 'electiveCs', 'emergencyCs'] }),
      f('laborComplications', 'ticks', {
        options: ['pph', 'praevia', 'abruption', 'fetalDistress'],
        wide: true,
      }),
      f('laborComplicationsOther'),
      f('anesthesia'),
      f('maternalAntibiotics', 'ynu'),
      f('otherDrugs', 'ynu'),
    ],
  },
  {
    id: 'sepsis',
    fields: [
      f('sepsisRisks', 'ticks', {
        options: ['prom', 'maternalFever', 'prematurity', 'maternalInfection', 'bornEnRoute'],
        wide: true,
      }),
      f('sepsisOther'),
    ],
  },
  {
    id: 'newborn',
    fields: [
      f('resuscitation', 'ynu'),
      f('resusSteps', 'ticks', {
        options: ['stimulation', 'suctioning', 'bmv', 'oxygen', 'intubation', 'chestCompressions'],
        wide: true,
      }),
      f('apgar1', 'number'),
      f('apgar5', 'number'),
      f('apgar10', 'number'),
      f('hie', 'ynu'),
      f('hieGrade', 'choice', { options: ['mild', 'moderate', 'severe'] }),
    ],
  },
  {
    id: 'drugs',
    fields: [
      f('allergies', 'ynu'),
      f('immunization', 'ynu'),
      f('immunizationList'),
      f('vitaminK', 'ynu'),
      f('tetracycline', 'ynu'),
      f('surfactant', 'ynu'),
    ],
  },
  {
    id: 'state',
    fields: [
      f('adverse24h', 'ynu'),
      f('spo2Pre', 'number', { unit: 'percent' }),
      f('spo2Post', 'number', { unit: 'percent' }),
      f('temp', 'number', { unit: 'celsius' }),
      f('hr', 'number'),
      f('rr', 'number'),
      f('bp'),
      f('neuro', 'choice', { options: ['active', 'lethargic', 'unresponsive', 'seizures'] }),
    ],
  },
  {
    id: 'breathing',
    fields: [
      f('respSupport', 'choice', { options: ['none', 'lowFlow', 'hft', 'cpap', 'ventilation'] }),
      f('ventSettings'),
      f('bloodGas', 'yn'),
    ],
  },
  {
    id: 'circulation',
    fields: [
      f('ivFluid', 'number', { unit: 'mlKgDay' }),
      f('passedUrine', 'ynu'),
      f('inotropes', 'ynu'),
      f('inotropesWhich'),
    ],
  },
  {
    id: 'feeding',
    fields: [
      f('npo', 'yn'),
      f('lastFeedAt', 'time'),
      f('feedVolume'),
      f('feedType', 'choice', { options: ['breastmilk', 'other'] }),
      f('passedStool', 'ynu'),
      f('ngTube', 'yn'),
      f('painSedation'),
    ],
  },
  {
    id: 'lines',
    fields: [f('peripheralIv', 'ynu'), f('centralIv', 'ynu'), f('intraosseous', 'ynu')],
  },
  {
    id: 'infection',
    fields: [
      f('antibiotics', 'area', { wide: true }),
      f('arvs', 'choice', { options: ['yes', 'no', 'na'] }),
    ],
  },
  {
    id: 'lab',
    fields: [
      f('glucose'),
      f('hb'),
      f('wbc'),
      f('platelets'),
      f('crp'),
      f('biliTotal'),
      f('biliDirect'),
      f('ue'),
      f('cultures'),
    ],
  },
  {
    id: 'imaging',
    fields: [
      f('imagingResults', 'area', { wide: true }),
      f('imagingReport', 'yn'),
      f('labReports', 'yn'),
    ],
  },
]

export const MATERNITY_SECTIONS: readonly ExtraSection[] = [
  {
    id: 'obstetric',
    fields: [
      f('gravida', 'number'),
      f('parity', 'number'),
      f('living', 'number'),
      f('abortion', 'number'),
      f('stillbirth', 'number'),
      f('neonatalDeath', 'number'),
      f('pretermBirth', 'number'),
      f('lmp', 'date'),
      f('edd', 'date'),
      f('gestAge'),
      f('muac', 'number', { unit: 'cm' }),
      f('ancCount', 'number'),
      f('tetanusDoses', 'number'),
      f('partograph', 'yn'),
      f('history', 'area', { wide: true }),
      f('complications', 'area', { wide: true }),
    ],
  },
  {
    id: 'tests',
    fields: [f('hb'), f('hiv'), f('bloodGroup'), f('urineTest'), f('otherTests')],
  },
  {
    id: 'abdominal',
    fields: [f('presentation'), f('fundalHeight'), f('fhr'), f('contractions')],
  },
  {
    id: 'vaginal',
    fields: [
      f('veAt', 'datetime'),
      f('dilation'),
      f('effacement'),
      f('descent'),
      f('consistency'),
      f('position'),
      f('caput', 'yn'),
      f('moulding', 'yn'),
      f('membranes', 'yn'),
      f('romAt', 'datetime'),
      f('fluid', 'choice', { options: ['clear', 'meconium', 'bloody', 'offensive'] }),
      f('bloodLoss', 'number', { unit: 'ml' }),
    ],
  },
  {
    id: 'given',
    fields: [
      f('ivFluidsDose'),
      f('ivFluidsAt', 'datetime'),
      f('dexamethasoneDose'),
      f('dexamethasoneAt', 'datetime'),
      f('mgso4Dose'),
      f('mgso4At', 'datetime'),
      f('nifedipineDose'),
      f('nifedipineAt', 'datetime'),
      f('oxytocinDose'),
      f('oxytocinAt', 'datetime'),
      f('antibioticsName'),
      f('antibioticsAt', 'datetime'),
      f('otherTreatment', 'area', { wide: true }),
    ],
  },
  {
    id: 'attached',
    fields: [
      f('imaging', 'area', { wide: true }),
      f('attachedLab', 'yn'),
      f('attachedImaging', 'yn'),
      f('attachedOther'),
    ],
  },
]

export const sectionsOf = (form: TransferForm | null | undefined): readonly ExtraSection[] =>
  form === 'neonatal' ? NEONATAL_SECTIONS : form === 'maternity' ? MATERNITY_SECTIONS : []

type TFn = (key: string, vars?: Record<string, unknown>) => string

/** Is anything typed for this field? */
export const extraFilled = (v: ExtraValue | undefined): boolean =>
  Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== ''

/** "2026-12-08T14:05" as the papers say a date and time; anything else as it is. */
const whenWords = (s: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/.exec(s)
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}` : ''}` : s
}

/** A field's answer in words (the paper, and the summary on the screen); null: nothing typed. */
export function extraWords(
  form: TransferForm,
  field: ExtraField,
  v: ExtraValue | undefined,
  t: TFn,
): string | null {
  if (!extraFilled(v)) return null
  const opt = (o: string) => t(`transferForm.${form}.o.${field.key}.${o}`, { defaultValue: o })
  const unit = field.unit ? ` ${t(`transferForm.units.${field.unit}`)}` : ''
  switch (field.kind) {
    case 'ticks':
      return (Array.isArray(v) ? v : [String(v)]).map(opt).join(', ')
    case 'choice':
      return opt(String(v))
    case 'yn':
    case 'ynu':
      return t(`transferForm.answers.${v === true ? 'yes' : v === false ? 'no' : String(v)}`, {
        defaultValue: String(v),
      })
    case 'date':
    case 'datetime':
      return whenWords(String(v))
    default:
      return `${String(v).trim()}${unit}`
  }
}

/** The sections of a form that hold an answer, each with its filled fields in words. */
export function filledSections(
  form: TransferForm | null | undefined,
  extra: TransferExtra | null | undefined,
  t: TFn,
): {
  id: string
  title: string
  rows: { key: string; label: string; value: string; wide: boolean }[]
}[] {
  if (!form || form === 'general' || !extra) return []
  return sectionsOf(form)
    .map((s) => ({
      id: s.id,
      title: t(`transferForm.${form}.s.${s.id}`),
      rows: s.fields.flatMap((fd) => {
        const value = extraWords(form, fd, extra[fd.key], t)
        return value === null
          ? []
          : [
              {
                key: fd.key,
                label: t(`transferForm.${form}.f.${fd.key}`),
                value,
                wide: !!fd.wide || fd.kind === 'area' || value.length > 60,
              },
            ]
      }),
    }))
    .filter((s) => s.rows.length > 0)
}

/** The answers as the database is sent them: only what is filled, words trimmed. */
export function cleanExtra(
  form: TransferForm,
  extra: TransferExtra | null | undefined,
): TransferExtra {
  const out: TransferExtra = {}
  if (!extra) return out
  for (const s of sectionsOf(form))
    for (const fd of s.fields) {
      const v = extra[fd.key]
      if (!extraFilled(v)) continue
      out[fd.key] = typeof v === 'string' ? v.trim() : (v as ExtraValue)
    }
  return out
}
