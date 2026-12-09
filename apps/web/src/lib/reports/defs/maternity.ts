import i18n from '@/i18n'
import {
  fetchAncContacts,
  fetchBirths,
  type AncRow,
  type Baby,
  type Birth,
} from '@/lib/api/maternity'
import { maternityKnown } from '@/lib/api/permissions'
import { docDate, docMonthYear } from '@/lib/doc-style'
import { babyMarks, birthFigures, isCaesarean, todayKigali, visitsAfter } from '@/lib/maternity'
import { matFields, matWords, type MatFormId } from '@/lib/maternity-forms'
import type { AnyReportDef, ReportContext, ReportDef, ReportFilterDef } from './types'

/**
 * 0265 + 0266 + 0267 · The registers of maternity (Frank, 2026-12-09: "reports that may be asked
 * regarding this midwife services like total born this month or some kinds of analysis"):
 *
 *   - Babies born at the clinic: one row per baby, with its figures (born, alive, girls, boys,
 *     small, early, mean weight), by month, sex, way of birth, state at birth or who assisted;
 *   - Births: one row per birth (the mother, the way of birth, what happened, how she left);
 *   - Pregnancy follow-up: one row per antenatal contact;
 *   - Babies to see again: the visits after birth of each baby, done, due or late.
 *
 * For the manager and whoever records births; the database checks again.
 */
const t = (key: string, vars?: Record<string, unknown>) => i18n.t(key, vars ?? {}) as string
const PERIOD: ReportFilterDef = {
  key: 'period',
  label: 'report.period',
  kind: 'period',
  default: 'month',
}
const allowed = (ctx: ReportContext) =>
  maternityKnown() && (ctx.isManager || ctx.can('maternity.write'))

const word = (form: MatFormId, key: string, v: unknown): string | null => {
  const f = matFields(form).find((x) => x.key === key)
  return f ? matWords(t, f, v) || null : null
}
const num = (v: unknown): number | null => {
  const x = Number(String(v ?? '').replace(',', '.'))
  return v === undefined || v === null || v === '' || Number.isNaN(x) ? null : x
}
const modeWord = (b: Birth) => (b.mode ? t(`maternity.o.mode.${b.mode}`) : t('maternity.notSaid'))
const sexWord = (s: string) => t(`register.sexes.${s}`)
const leftWord = (l: string | null) => (l ? t(`maternity.o.leftAs.${l}`) : null)
const ageAt = (born: string | null, on: string): number | null => {
  if (!born) return null
  const a = new Date(born)
  const b = new Date(on)
  const y = b.getUTCFullYear() - a.getUTCFullYear()
  const before =
    b.getUTCMonth() < a.getUTCMonth() ||
    (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())
  return y - (before ? 1 : 0)
}

// ---------------------------------------------------------------- babies born at the clinic
interface BabyRow {
  b: Birth
  k: Baby
}
const babyRows = (births: Birth[]): BabyRow[] =>
  births.flatMap((b) => b.babies.map((k) => ({ b, k })))

const babies: ReportDef<BabyRow> = {
  id: 'maternity.babies',
  group: 'clinical',
  title: 'reports.mat.babies.title',
  description: 'reports.mat.babies.description',
  code: 'BIR',
  countLabel: 'reports.mat.count.babies',
  allowed,
  filters: [PERIOD],
  columns: [
    {
      key: 'number',
      label: 'reports.mat.c.babyNo',
      default: true,
      total: 'count',
      nowrap: true,
      value: (r) => r.k.number,
    },
    {
      key: 'bornAt',
      label: 'reports.mat.c.bornAt',
      kind: 'datetime',
      default: true,
      value: (r) => r.k.bornAt,
    },
    { key: 'name', label: 'reports.mat.c.baby', default: true, value: (r) => r.k.name },
    { key: 'fileNo', label: 'reports.pat.c.fileNo', nowrap: true, value: (r) => r.k.fileNumber },
    { key: 'sex', label: 'reports.mat.c.sex', default: true, value: (r) => sexWord(r.k.sex) },
    {
      key: 'state',
      label: 'reports.mat.c.state',
      default: true,
      value: (r) => t(`maternity.o.outcome.${r.k.outcome}`),
    },
    {
      key: 'weight',
      label: 'reports.mat.c.weight',
      kind: 'number',
      default: true,
      total: 'avg',
      value: (r) => r.k.weightG,
    },
    { key: 'length', label: 'reports.mat.c.length', kind: 'number', value: (r) => r.k.lengthCm },
    { key: 'head', label: 'reports.mat.c.head', kind: 'number', value: (r) => r.k.headCm },
    { key: 'apgar1', label: 'reports.mat.c.apgar1', kind: 'number', value: (r) => r.k.apgar1 },
    {
      key: 'apgar5',
      label: 'reports.mat.c.apgar5',
      kind: 'number',
      default: true,
      value: (r) => r.k.apgar5,
    },
    { key: 'apgar10', label: 'reports.mat.c.apgar10', kind: 'number', value: (r) => r.k.apgar10 },
    {
      key: 'weeks',
      label: 'reports.mat.c.weeks',
      kind: 'number',
      default: true,
      value: (r) => r.b.weeks,
    },
    { key: 'mode', label: 'reports.mat.c.mode', default: true, value: (r) => modeWord(r.b) },
    {
      key: 'marks',
      label: 'reports.mat.c.marks',
      value: (r) =>
        babyMarks(r.k, r.b.weeks)
          .map((m) => t(`maternity.marks.${m}`))
          .join(', ') || null,
    },
    { key: 'mother', label: 'reports.mat.c.mother', default: true, value: (r) => r.b.mother },
    {
      key: 'motherFile',
      label: 'reports.mat.c.motherFile',
      nowrap: true,
      value: (r) => r.b.fileNumber,
    },
    { key: 'phone', label: 'reports.mat.c.phone', nowrap: true, value: (r) => r.b.motherPhone },
    {
      key: 'district',
      label: 'reports.mat.c.district',
      value: (r) => r.b.motherDoc?.district ?? null,
    },
    { key: 'sector', label: 'reports.mat.c.sector', value: (r) => r.b.motherDoc?.sector ?? null },
    {
      key: 'father',
      label: 'reports.mat.c.father',
      value: (r) => (r.b.delivery.fatherName as string) ?? null,
    },
    {
      key: 'attendant',
      label: 'reports.mat.c.attendant',
      default: true,
      value: (r) => r.b.attendant?.name ?? null,
    },
    {
      key: 'vitaminK',
      label: 'reports.mat.c.vitaminK',
      value: (r) => word('newborn', 'vitaminK', r.k.details.vitaminK),
    },
    {
      key: 'eye',
      label: 'reports.mat.c.eye',
      value: (r) => word('newborn', 'eyeOintment', r.k.details.eyeOintment),
    },
    {
      key: 'breastfed',
      label: 'reports.mat.c.breastfed',
      value: (r) => word('newborn', 'breastfedHour', r.k.details.breastfedHour),
    },
    {
      key: 'resuscitation',
      label: 'reports.mat.c.resuscitation',
      value: (r) => word('newborn', 'resuscitation', r.k.details.resuscitation),
    },
    {
      key: 'vaccines',
      label: 'reports.mat.c.vaccines',
      default: true,
      value: (r) => word('newborn', 'vaccines', r.k.details.vaccines),
    },
    { key: 'left', label: 'reports.mat.c.left', default: true, value: (r) => leftWord(r.k.leftAs) },
    { key: 'leftAt', label: 'reports.mat.c.leftAt', kind: 'datetime', value: (r) => r.k.leftAt },
    { key: 'regNo', label: 'reports.mat.c.regNo', nowrap: true, value: (r) => r.k.regNo },
    { key: 'visits', label: 'reports.mat.c.visits', value: (r) => r.k.visits.join(', ') || null },
    { key: 'birthNo', label: 'reports.mat.c.birthNo', nowrap: true, value: (r) => r.b.number },
  ],
  load: async (f) => babyRows(await fetchBirths(f.period.from, f.period.to)),
  figures: (rows) => {
    const f = birthFigures([...new Set(rows.map((r) => r.b))])
    return [
      { label: 'reports.mat.fig.babies', value: f.babies },
      { label: 'reports.mat.fig.alive', value: f.alive },
      { label: 'reports.mat.fig.stillborn', value: f.stillborn },
      { label: 'reports.mat.fig.girls', value: f.girls },
      { label: 'reports.mat.fig.boys', value: f.boys },
      { label: 'reports.mat.fig.small', value: f.small },
      { label: 'reports.mat.fig.early', value: f.early },
      { label: 'reports.mat.fig.meanWeight', value: f.meanWeight ?? 0, unit: 'reports.mat.unit.g' },
    ]
  },
  groups: [
    {
      key: 'month',
      label: 'reports.mat.g.month',
      heading: 'reports.mat.c.month',
      value: (r) => docMonthYear(r.k.bornAt),
      order: (r) => r.k.bornAt.slice(0, 7),
    },
    {
      key: 'sex',
      label: 'reports.mat.g.sex',
      heading: 'reports.mat.c.sex',
      value: (r) => sexWord(r.k.sex),
    },
    {
      key: 'mode',
      label: 'reports.mat.g.mode',
      heading: 'reports.mat.c.mode',
      value: (r) => modeWord(r.b),
    },
    {
      key: 'state',
      label: 'reports.mat.g.state',
      heading: 'reports.mat.c.state',
      value: (r) => t(`maternity.o.outcome.${r.k.outcome}`),
    },
    {
      key: 'attendant',
      label: 'reports.mat.g.attendant',
      heading: 'reports.mat.c.attendant',
      value: (r) => r.b.attendant?.name ?? t('maternity.notSaid'),
    },
    {
      key: 'day',
      label: 'reports.pat.g.day',
      heading: 'reports.pat.c.day',
      value: (r) => docDate(r.k.bornAt),
      order: (r) => r.k.bornAt.slice(0, 10),
    },
  ],
  defaultSort: { key: 'bornAt', dir: 'desc' },
  wide: true,
}

// ---------------------------------------------------------------- births
const births: ReportDef<Birth> = {
  id: 'maternity.births',
  group: 'clinical',
  title: 'reports.mat.births.title',
  description: 'reports.mat.births.description',
  code: 'DLV',
  countLabel: 'reports.mat.count.births',
  allowed,
  filters: [PERIOD],
  columns: [
    {
      key: 'number',
      label: 'reports.mat.c.birthNo',
      default: true,
      total: 'count',
      nowrap: true,
      value: (b) => b.number,
    },
    {
      key: 'bornAt',
      label: 'reports.mat.c.bornAt',
      kind: 'datetime',
      default: true,
      value: (b) => b.deliveredAt,
    },
    { key: 'mother', label: 'reports.mat.c.mother', default: true, value: (b) => b.mother },
    {
      key: 'motherFile',
      label: 'reports.mat.c.motherFile',
      default: true,
      nowrap: true,
      value: (b) => b.fileNumber,
    },
    {
      key: 'age',
      label: 'reports.mat.c.motherAge',
      kind: 'number',
      default: true,
      value: (b) => ageAt(b.motherBirthDate, b.deliveredAt ?? b.admittedAt),
    },
    { key: 'phone', label: 'reports.mat.c.phone', nowrap: true, value: (b) => b.motherPhone },
    {
      key: 'district',
      label: 'reports.mat.c.district',
      value: (b) => b.motherDoc?.district ?? null,
    },
    {
      key: 'gravida',
      label: 'reports.mat.c.gravida',
      kind: 'number',
      value: (b) => num(b.admission.gravida),
    },
    {
      key: 'parity',
      label: 'reports.mat.c.parity',
      kind: 'number',
      value: (b) => num(b.admission.parity),
    },
    {
      key: 'contacts',
      label: 'reports.mat.c.contacts',
      kind: 'number',
      value: (b) => num(b.admission.ancCount),
    },
    {
      key: 'weeks',
      label: 'reports.mat.c.weeks',
      kind: 'number',
      default: true,
      value: (b) => b.weeks,
    },
    { key: 'mode', label: 'reports.mat.c.mode', default: true, value: modeWord },
    {
      key: 'reason',
      label: 'reports.mat.c.csReason',
      sensitive: true,
      value: (b) => (b.delivery.csReason as string) ?? null,
    },
    {
      key: 'babies',
      label: 'reports.mat.c.babies',
      kind: 'number',
      default: true,
      total: 'sum',
      value: (b) => b.babies.length,
    },
    {
      key: 'alive',
      label: 'reports.mat.c.alive',
      kind: 'number',
      total: 'sum',
      value: (b) => b.babies.filter((k) => k.outcome === 'alive').length,
    },
    {
      key: 'attendant',
      label: 'reports.mat.c.attendant',
      default: true,
      value: (b) => b.attendant?.name ?? null,
    },
    {
      key: 'admittedAt',
      label: 'reports.mat.c.admittedAt',
      kind: 'datetime',
      value: (b) => b.admittedAt,
    },
    {
      key: 'hours',
      label: 'reports.mat.c.hours',
      kind: 'number',
      value: (b) =>
        b.deliveredAt
          ? Math.max(
              0,
              Math.round((Date.parse(b.deliveredAt) - Date.parse(b.admittedAt)) / 360_000) / 10,
            )
          : null,
    },
    {
      key: 'bloodLoss',
      label: 'reports.mat.c.bloodLoss',
      kind: 'number',
      value: (b) => num(b.delivery.bloodLossMl),
    },
    {
      key: 'perineum',
      label: 'reports.mat.c.perineum',
      value: (b) => word('delivery', 'perineum', b.delivery.perineum),
    },
    {
      key: 'complications',
      label: 'reports.mat.c.complications',
      default: true,
      sensitive: true,
      value: (b) => word('delivery', 'complications', b.delivery.complications),
    },
    {
      key: 'left',
      label: 'reports.mat.c.motherLeft',
      default: true,
      value: (b) => leftWord(b.motherLeft),
    },
    {
      key: 'leftAt',
      label: 'reports.mat.c.leftAt',
      kind: 'datetime',
      value: (b) => b.motherLeftAt,
    },
    { key: 'insurer', label: 'reports.mat.c.insurer', value: (b) => b.insurer },
    { key: 'bill', label: 'reports.mat.c.bill', nowrap: true, value: (b) => b.billNumber },
    {
      key: 'billTotal',
      label: 'reports.mat.c.billTotal',
      kind: 'money',
      total: 'sum',
      value: (b) => b.billTotal ?? null,
    },
  ],
  load: async (f) => fetchBirths(f.period.from, f.period.to),
  figures: (rows) => {
    const f = birthFigures(rows)
    return [
      { label: 'reports.mat.fig.births', value: f.births },
      { label: 'reports.mat.fig.normal', value: f.normal },
      { label: 'reports.mat.fig.assisted', value: f.assisted },
      { label: 'reports.mat.fig.caesarean', value: f.caesarean },
      { label: 'reports.mat.fig.multiple', value: f.multiple },
      { label: 'reports.mat.fig.mothersTransferred', value: f.mothersTransferred },
    ]
  },
  groups: [
    {
      key: 'month',
      label: 'reports.mat.g.month',
      heading: 'reports.mat.c.month',
      value: (b) => docMonthYear(b.deliveredAt ?? b.admittedAt),
      order: (b) => (b.deliveredAt ?? b.admittedAt).slice(0, 7),
    },
    { key: 'mode', label: 'reports.mat.g.mode', heading: 'reports.mat.c.mode', value: modeWord },
    {
      key: 'kind',
      label: 'reports.mat.g.kind',
      heading: 'reports.mat.c.kind',
      value: (b) =>
        t(
          isCaesarean(b.mode)
            ? 'reports.mat.fig.caesarean'
            : b.mode === 'svd'
              ? 'reports.mat.fig.normal'
              : 'reports.mat.fig.assisted',
        ),
    },
    {
      key: 'attendant',
      label: 'reports.mat.g.attendant',
      heading: 'reports.mat.c.attendant',
      value: (b) => b.attendant?.name ?? t('maternity.notSaid'),
    },
    {
      key: 'day',
      label: 'reports.pat.g.day',
      heading: 'reports.pat.c.day',
      value: (b) => docDate(b.deliveredAt ?? b.admittedAt),
      order: (b) => (b.deliveredAt ?? b.admittedAt).slice(0, 10),
    },
  ],
  defaultSort: { key: 'bornAt', dir: 'desc' },
  wide: true,
}

// ---------------------------------------------------------------- pregnancy follow-up
const contacts: ReportDef<AncRow> = {
  id: 'maternity.contacts',
  group: 'clinical',
  title: 'reports.mat.contacts.title',
  description: 'reports.mat.contacts.description',
  code: 'ANC',
  countLabel: 'reports.mat.count.contacts',
  allowed,
  filters: [PERIOD],
  columns: [
    {
      key: 'at',
      label: 'reports.mat.c.at',
      kind: 'datetime',
      default: true,
      total: 'count',
      value: (r) => r.at,
    },
    { key: 'patient', label: 'reports.mat.c.woman', default: true, value: (r) => r.patient },
    {
      key: 'fileNo',
      label: 'reports.pat.c.fileNo',
      default: true,
      nowrap: true,
      value: (r) => r.fileNumber,
    },
    {
      key: 'age',
      label: 'reports.mat.c.motherAge',
      kind: 'number',
      value: (r) => ageAt(r.birthDate, r.at),
    },
    { key: 'phone', label: 'reports.mat.c.phone', nowrap: true, value: (r) => r.phone },
    {
      key: 'no',
      label: 'reports.mat.c.contactNo',
      kind: 'number',
      default: true,
      value: (r) => r.no,
    },
    {
      key: 'weeks',
      label: 'reports.mat.c.weeks',
      kind: 'number',
      default: true,
      value: (r) => r.weeks,
    },
    {
      key: 'weight',
      label: 'reports.mat.c.weightKg',
      kind: 'number',
      default: true,
      value: (r) => num(r.details.weight),
    },
    {
      key: 'bp',
      label: 'reports.mat.c.bp',
      default: true,
      nowrap: true,
      value: (r) =>
        r.details.bpSys ? `${String(r.details.bpSys)}/${String(r.details.bpDia ?? '')}` : null,
    },
    { key: 'fhr', label: 'reports.mat.c.fhr', kind: 'number', value: (r) => num(r.details.fhr) },
    { key: 'hb', label: 'reports.mat.c.hb', kind: 'number', value: (r) => num(r.details.hb) },
    {
      key: 'given',
      label: 'reports.mat.c.given',
      value: (r) => word('contact', 'given', r.details.given),
    },
    {
      key: 'danger',
      label: 'reports.mat.c.danger',
      default: true,
      sensitive: true,
      value: (r) => word('contact', 'dangerSigns', r.details.dangerSigns),
    },
    {
      key: 'nextOn',
      label: 'reports.mat.c.nextOn',
      kind: 'date',
      default: true,
      value: (r) => r.nextOn,
    },
    { key: 'edd', label: 'reports.mat.c.edd', kind: 'date', value: (r) => r.edd },
    {
      key: 'pregnancy',
      label: 'reports.mat.c.pregnancyNo',
      nowrap: true,
      value: (r) => r.pregnancy,
    },
    { key: 'by', label: 'reports.mat.c.by', default: true, value: (r) => r.by },
  ],
  load: async (f) => fetchAncContacts(f.period.from, f.period.to),
  figures: (rows) => [
    { label: 'reports.mat.fig.contacts', value: rows.length },
    { label: 'reports.mat.fig.women', value: new Set(rows.map((r) => r.patientId)).size },
    { label: 'reports.mat.fig.first', value: rows.filter((r) => r.no === 1).length },
    {
      label: 'reports.mat.fig.firstEarly',
      value: rows.filter((r) => r.no === 1 && r.weeks != null && r.weeks <= 12).length,
    },
    {
      label: 'reports.mat.fig.danger',
      value: rows.filter(
        (r) => Array.isArray(r.details.dangerSigns) && r.details.dangerSigns.length > 0,
      ).length,
    },
  ],
  groups: [
    {
      key: 'month',
      label: 'reports.mat.g.month',
      heading: 'reports.mat.c.month',
      value: (r) => docMonthYear(r.at),
      order: (r) => r.at.slice(0, 7),
    },
    {
      key: 'no',
      label: 'reports.mat.g.contactNo',
      heading: 'reports.mat.c.contactNo',
      value: (r) => String(r.no),
      order: (r) => r.no,
    },
    {
      key: 'by',
      label: 'reports.mat.g.by',
      heading: 'reports.mat.c.by',
      value: (r) => r.by ?? t('maternity.notSaid'),
    },
    {
      key: 'day',
      label: 'reports.pat.g.day',
      heading: 'reports.pat.c.day',
      value: (r) => docDate(r.at),
      order: (r) => r.at.slice(0, 10),
    },
  ],
  defaultSort: { key: 'at', dir: 'desc' },
  wide: true,
}

// ---------------------------------------------------------------- babies to see again
const visitWord = (r: BabyRow, no: number): string => {
  const v = visitsAfter(todayKigali(new Date(r.k.bornAt)), r.k.visits, todayKigali()).find(
    (x) => x.no === no,
  )
  if (!v) return ''
  return v.state === 'done'
    ? t('maternity.visit.state.done')
    : `${t(`maternity.visit.state.${v.state}`)} · ${docDate(v.dueOn)}`
}
const lateVisits = (r: BabyRow) =>
  visitsAfter(todayKigali(new Date(r.k.bornAt)), r.k.visits, todayKigali()).filter(
    (v) => v.state === 'late',
  ).length

const followUp: ReportDef<BabyRow> = {
  id: 'maternity.followUp',
  group: 'clinical',
  title: 'reports.mat.followUp.title',
  description: 'reports.mat.followUp.description',
  code: 'PNC',
  countLabel: 'reports.mat.count.babies',
  allowed,
  filters: [PERIOD],
  columns: [
    {
      key: 'bornAt',
      label: 'reports.mat.c.bornAt',
      kind: 'date',
      default: true,
      total: 'count',
      value: (r) => r.k.bornAt,
    },
    { key: 'name', label: 'reports.mat.c.baby', default: true, value: (r) => r.k.name },
    {
      key: 'fileNo',
      label: 'reports.pat.c.fileNo',
      default: true,
      nowrap: true,
      value: (r) => r.k.fileNumber,
    },
    { key: 'weight', label: 'reports.mat.c.weight', kind: 'number', value: (r) => r.k.weightG },
    {
      key: 'marks',
      label: 'reports.mat.c.marks',
      default: true,
      value: (r) =>
        babyMarks(r.k, r.b.weeks)
          .map((m) => t(`maternity.marks.${m}`))
          .join(', ') || null,
    },
    { key: 'mother', label: 'reports.mat.c.mother', default: true, value: (r) => r.b.mother },
    {
      key: 'phone',
      label: 'reports.mat.c.phone',
      default: true,
      nowrap: true,
      value: (r) => r.b.motherPhone,
    },
    { key: 'sector', label: 'reports.mat.c.sector', value: (r) => r.b.motherDoc?.sector ?? null },
    { key: 'visit1', label: 'reports.mat.c.visit1', default: true, value: (r) => visitWord(r, 1) },
    { key: 'visit2', label: 'reports.mat.c.visit2', default: true, value: (r) => visitWord(r, 2) },
    { key: 'visit3', label: 'reports.mat.c.visit3', default: true, value: (r) => visitWord(r, 3) },
    { key: 'regNo', label: 'reports.mat.c.regNo', nowrap: true, value: (r) => r.k.regNo },
  ],
  load: async (f) =>
    babyRows(await fetchBirths(f.period.from, f.period.to)).filter(
      (r) => r.k.outcome === 'alive' && r.k.leftAs !== 'died',
    ),
  figures: (rows) => [
    { label: 'reports.mat.fig.alive', value: rows.length },
    { label: 'reports.mat.fig.lateVisit', value: rows.filter((r) => lateVisits(r) > 0).length },
    {
      label: 'reports.mat.fig.allVisits',
      value: rows.filter((r) => r.k.visits.length >= 3).length,
    },
    { label: 'reports.mat.fig.notRegistered', value: rows.filter((r) => !r.k.regNo).length },
  ],
  groups: [
    {
      key: 'month',
      label: 'reports.mat.g.month',
      heading: 'reports.mat.c.month',
      value: (r) => docMonthYear(r.k.bornAt),
      order: (r) => r.k.bornAt.slice(0, 7),
    },
  ],
  defaultSort: { key: 'bornAt', dir: 'desc' },
  wide: true,
}

/** The maternity reports, in the order the side list shows them. */
export const MATERNITY_REPORTS: AnyReportDef[] = [babies, births, contacts, followUp]
