import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { addDays, nowKigali, todayKigali } from '@/lib/maternity'
import { cleanMat, type MatValues } from '@/lib/maternity-forms'
import { apiError, isMissingFunction } from './errors'
import type { DocPatient, DocPerson } from './patients'

/**
 * 0265 + 0266 + 0267 · Maternity (Frank, 2026-12-09: every way of birth; the births recorded so
 * that a paper is printed for the newborn, with the reports asked about the midwives' work; the
 * newborn's care on the mother's bill; vaccines at birth when given; midwives, doctors and nurses
 * record; all of it built before the clinic starts the service).
 *
 *   - a pregnancy followed (PRG-…) with its antenatal contacts, each on a visit of the woman;
 *   - the birth of a visit (DLV-…): the admission, the labour line by line, the birth, each baby
 *     (BIR-…; a baby born alive gets a patient file tied to the mother), the rounds after the
 *     birth, the checks before leaving;
 *   - the visits after birth, on a later visit of the mother or of the baby.
 *
 * Live: save_pregnancy, end_pregnancy, save_anc_contact, open_birth, save_birth, save_newborn,
 * save_labour_exam, save_postnatal_check, set_newborn_registration, set_newborn_bill_lines,
 * visit_maternity,
 * maternity_board, maternity_register, anc_register, patient_family, birth_record
 * (migration 20270324).
 */
export const BIRTH_MODES = [
  'svd',
  'vacuum',
  'forceps',
  'breech',
  'cs_planned',
  'cs_emergency',
] as const
export type BirthMode = (typeof BIRTH_MODES)[number]
export type BabyOutcome = 'alive' | 'stillborn_fresh' | 'stillborn_macerated'
export type LeftAs = 'home' | 'transferred' | 'died'
export type CheckKind = 'round' | 'leaving' | 'visit'
export const PREGNANCY_ENDS = [
  'born_elsewhere',
  'miscarriage',
  'transferred',
  'lost',
  'other',
] as const
export type PregnancyEnd = (typeof PREGNANCY_ENDS)[number] | 'born_here'

export interface AncContact {
  id: string
  no: number
  at: string
  atLocal: string
  weeks: number | null
  nextOn: string | null
  details: MatValues
  encounterId: string | null
  by: string | null
}
export interface Pregnancy {
  id: string
  number: string
  patientId: string
  patient: string
  fileNumber: string
  phone: string | null
  birthDate: string | null
  /** First day of the last period (yyyy-mm-dd). */
  lmp: string | null
  /** Expected date of birth. */
  edd: string | null
  details: MatValues
  status: 'open' | 'ended'
  endedOn: string | null
  endReason: PregnancyEnd | null
  openedAt: string
  openedBy: string | null
  contacts: AncContact[]
}
export interface Baby {
  id: string
  number: string
  /** 1 for a single baby; 1, 2… for twins. */
  seq: number
  /** The baby's own patient file (none for a stillborn). */
  patientId: string | null
  name: string | null
  fileNumber: string | null
  outcome: BabyOutcome
  sex: 'female' | 'male' | 'unknown'
  bornAt: string
  bornLocal: string
  weightG: number | null
  lengthCm: number | null
  headCm: number | null
  apgar1: number | null
  apgar5: number | null
  apgar10: number | null
  details: MatValues
  leftAs: LeftAs | null
  leftAt: string | null
  /** The number the civil registry gave the child. */
  regNo: string | null
  regOn: string | null
  /** The visits after birth written (1, 2, 3). */
  visits: number[]
}
export interface LabourExam {
  id: string
  at: string
  atLocal: string
  details: MatValues
  by: string | null
}
export interface PostnatalCheck {
  id: string
  /** null = the mother. */
  newbornId: string | null
  kind: CheckKind
  visitNo: number | null
  at: string
  atLocal: string
  details: MatValues
  encounterId: string | null
  by: string | null
}
export interface MotherDoc extends Partial<DocPatient> {
  nationalId?: string | null
  idNumber?: string | null
  maritalStatus?: string | null
  occupation?: string | null
  province?: string | null
  district?: string | null
  sector?: string | null
  cell?: string | null
  village?: string | null
}
export interface Birth {
  id: string
  number: string
  encounterId: string
  visitReference: string | null
  visitOpen: boolean
  motherId: string
  mother: string
  fileNumber: string
  motherBirthDate: string | null
  motherPhone: string | null
  motherDoc: MotherDoc | null
  pregnancyId: string | null
  pregnancy: {
    number: string
    lmp: string | null
    edd: string | null
    details: MatValues
    contacts: number
  } | null
  admittedAt: string
  admittedLocal: string
  admission: MatValues
  status: 'labour' | 'delivered' | 'closed'
  deliveredAt: string | null
  deliveredLocal: string | null
  mode: BirthMode | null
  /** Weeks of pregnancy at the birth. */
  weeks: number | null
  attendantId: string | null
  attendant: DocPerson | null
  delivery: MatValues
  motherLeft: LeftAs | null
  motherLeftAt: string | null
  recordedBy: string | null
  babies: Baby[]
  exams: LabourExam[]
  checks: PostnatalCheck[]
  /** The lines of the mother's bill, each with the baby it is for (the newborn's care). */
  billLines: BillLine[]
  billNumber: string | null
  /** Only for who reads the finance reports. */
  billTotal?: number | null
  insurer: string | null
}
export interface BillLine {
  id: string
  description: string
  quantity: number
  /** The baby this line is for; null = the mother. */
  forNewbornId: string | null
}
export interface VisitMaternity {
  patientId: string
  sex: string
  birthDate: string | null
  visitOpen: boolean
  /** The woman's pregnancy being followed. */
  pregnancy: Pregnancy | null
  /** The birth of this visit. */
  birth: Birth | null
  /** A birth of the last ten weeks, on an earlier visit (the visits after birth). */
  recent: Birth | null
  /** The patient is a baby born at the clinic. */
  bornHere: { newbornId: string; birth: Birth } | null
}
export interface BoardBaby {
  newbornId: string
  number: string
  patientId: string
  name: string
  fileNumber: string
  bornAt: string
  sex: string
  weightG: number | null
  leftAs: LeftAs | null
  mother: string
  motherId: string
  phone: string | null
  visits: number[]
}
export interface MaternityBoard {
  births: Birth[]
  pregnancies: Pregnancy[]
  babies: BoardBaby[]
}
export interface AncRow {
  id: string
  no: number
  at: string
  weeks: number | null
  nextOn: string | null
  details: MatValues
  by: string | null
  pregnancy: string
  lmp: string | null
  edd: string | null
  pregnancyDetails: MatValues
  patientId: string
  patient: string
  fileNumber: string
  birthDate: string | null
  phone: string | null
}
export interface FamilyChild {
  newbornId: string
  number: string
  birthId: string
  bornAt: string
  outcome: BabyOutcome
  sex: string
  weightG: number | null
  patientId: string | null
  name: string | null
  fileNumber: string | null
}
export interface PatientFamily {
  /** For a baby born at the clinic: its birth and its mother. */
  born: {
    newbornId: string
    number: string
    birthId: string
    bornAt: string
    weightG: number | null
    regNo: string | null
    motherId: string
    mother: string
    motherFileNumber: string
  } | null
  /** For a mother: her children born at the clinic. */
  children: FamilyChild[]
  /** May this person open the birth record (and print its papers)? */
  mayOpen: boolean
}

/** Who the visit is about, for sample mode (no database to ask). */
export interface SampleWho {
  patientId: string
  patient: string
  fileNumber: string
  sex?: string
  birthDate?: string | null
  phone?: string | null
  by?: string
}

// ---------------------------------------------------------------- sample mode (no Supabase)
const S = {
  pregnancies: [] as Pregnancy[],
  births: [] as Birth[],
  visits: new Map<string, SampleWho>(),
  seq: { prg: 0, dlv: 0, bir: 0, row: 0 },
  seeded: false,
}
const SAMPLE_ATTENDANT: DocPerson = {
  id: 'u-mw',
  name: 'Mukandayisenga Claudine',
  role: 'midwife',
  specialty: null,
  registrationNo: 'NCNM/A1/4471',
  registrationBody: 'NCNM',
}
const year = () => todayKigali().slice(0, 4)
const no = (prefix: string, n: number) => `${prefix}-${year()}-${String(n).padStart(6, '0')}`
const rowId = (p: string) => `${p}-${++S.seq.row}`
const toIso = (local: string | undefined) =>
  local ? new Date(`${local.slice(0, 16)}:00+02:00`).toISOString() : new Date().toISOString()
const numOf = (v: unknown): number | null => {
  const x = Number(String(v ?? '').replace(',', '.'))
  return v === undefined || v === null || v === '' || Number.isNaN(x) ? null : x
}
const without = (d: MatValues, keys: string[]): MatValues =>
  Object.fromEntries(Object.entries(d).filter(([k]) => !keys.includes(k)))
const refuse = (hint: string): Error => Object.assign(new Error(hint), { hint })

function seedSample() {
  if (S.seeded) return
  S.seeded = true
  const today = todayKigali()
  // a pregnancy followed, 30 weeks today, three contacts written
  const lmp = addDays(today, -30 * 7 - 2)
  S.pregnancies.push({
    id: 'prg-s1',
    number: no('PRG', ++S.seq.prg),
    patientId: 'p-104',
    patient: 'Mukeshimana Vestine',
    fileNumber: 'MMC-000104',
    phone: '0788 412 905',
    birthDate: '1996-03-14',
    lmp,
    edd: addDays(lmp, 280),
    details: { gravida: '2', parity: '1', living: '1', bloodGroup: 'O+', hiv: 'negative' },
    status: 'open',
    endedOn: null,
    endReason: null,
    openedAt: toIso(`${addDays(lmp, 11 * 7)}T09:10`),
    openedBy: SAMPLE_ATTENDANT.name,
    contacts: [11, 20, 26].map((w, i) => ({
      id: `anc-s${i + 1}`,
      no: i + 1,
      at: toIso(`${addDays(lmp, w * 7)}T09:30`),
      atLocal: `${addDays(lmp, w * 7)}T09:30`,
      weeks: w,
      nextOn: addDays(lmp, [20, 26, 30][i]! * 7),
      details: { weight: String(58 + i * 3), bpSys: '112', bpDia: '70', fhr: i ? '144' : '' },
      encounterId: null,
      by: SAMPLE_ATTENDANT.name,
    })),
  })
  // a birth five days ago: mother and baby went home the next day
  const day = addDays(today, -5)
  const birthId = 'dlv-s1'
  S.births.push({
    id: birthId,
    number: no('DLV', ++S.seq.dlv),
    encounterId: 'sample-birth-1',
    visitReference: null,
    visitOpen: false,
    motherId: 'p-102',
    mother: 'Uwimana Diane',
    fileNumber: 'MMC-000102',
    motherBirthDate: '1994-08-02',
    motherPhone: '0788 300 114',
    motherDoc: {
      district: 'Gatsibo',
      sector: 'Kiramuruzi',
      maritalStatus: 'married',
      insurer: null,
    },
    pregnancyId: null,
    pregnancy: null,
    admittedAt: toIso(`${day}T02:40`),
    admittedLocal: `${day}T02:40`,
    admission: { gravida: '3', parity: '2', weeks: '39', ancCount: '4', membranes: 'intact' },
    status: 'closed',
    deliveredAt: toIso(`${day}T07:15`),
    deliveredLocal: `${day}T07:15`,
    mode: 'svd',
    weeks: 39,
    attendantId: SAMPLE_ATTENDANT.id,
    attendant: SAMPLE_ATTENDANT,
    delivery: {
      oxytocinGiven: 'yes',
      placenta: 'complete',
      bloodLossMl: '250',
      perineum: 'intact',
      motherCondition: 'good',
      fatherName: 'Habimana Jean Bosco',
    },
    motherLeft: 'home',
    motherLeftAt: toIso(`${addDays(day, 1)}T10:00`),
    recordedBy: SAMPLE_ATTENDANT.name,
    babies: [
      {
        id: 'bir-s1',
        number: no('BIR', ++S.seq.bir),
        seq: 1,
        patientId: 'p-baby-1',
        name: 'Baby of Uwimana Diane',
        fileNumber: 'MMC-000901',
        outcome: 'alive',
        sex: 'female',
        bornAt: toIso(`${day}T07:15`),
        bornLocal: `${day}T07:15`,
        weightG: 3200,
        lengthCm: 49,
        headCm: 34,
        apgar1: 8,
        apgar5: 9,
        apgar10: 10,
        details: {
          criedAtOnce: 'yes',
          skinToSkin: 'yes',
          cordClamp: 'm1to3',
          breastfedHour: 'yes',
          vitaminK: 'yes',
          eyeOintment: 'yes',
          vaccines: ['bcg', 'polio0', 'hepB0'],
        },
        leftAs: 'home',
        leftAt: toIso(`${addDays(day, 1)}T10:00`),
        regNo: null,
        regOn: null,
        visits: [1],
      },
    ],
    exams: [
      {
        id: 'lab-s1',
        at: toIso(`${day}T03:00`),
        atLocal: `${day}T03:00`,
        details: { dilation: '5', contractions: '3', fhr: '138', bpSys: '118', bpDia: '74' },
        by: SAMPLE_ATTENDANT.name,
      },
      {
        id: 'lab-s2',
        at: toIso(`${day}T06:00`),
        atLocal: `${day}T06:00`,
        details: { dilation: '9', contractions: '4', fhr: '142', labourFluid: 'clear' },
        by: SAMPLE_ATTENDANT.name,
      },
    ],
    checks: [
      {
        id: 'chk-s1',
        newbornId: 'bir-s1',
        kind: 'visit',
        visitNo: 1,
        at: toIso(`${addDays(day, 3)}T09:00`),
        atLocal: `${addDays(day, 3)}T09:00`,
        details: { weightG: '3150', temp: '36.9', feeding: 'breast', cord: 'clean' },
        encounterId: null,
        by: SAMPLE_ATTENDANT.name,
      },
    ],
    billLines: [
      {
        id: 'line-s1',
        description: 'Spontaneous vaginal delivery',
        quantity: 1,
        forNewbornId: null,
      },
      {
        id: 'line-s2',
        description: 'Post partum care to the newborn',
        quantity: 1,
        forNewbornId: 'bir-s1',
      },
    ],
    billNumber: null,
    billTotal: 60_872,
    insurer: null,
  })
}

const sBirth = (id: string): Birth => {
  const b = S.births.find((x) => x.id === id)
  if (!b) throw refuse('mat_missing')
  return b
}
const sPregnancy = (id: string): Pregnancy => {
  const g = S.pregnancies.find((x) => x.id === id)
  if (!g) throw refuse('mat_missing')
  return g
}
const copy = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X
/** The sample visit page calls its patient p-sample: she is Mukamana Alice, file p-1. */
const samplePid = (id: string) => (id === 'p-sample' ? 'p-1' : id)

function sampleVisit(encounterId: string, who?: SampleWho): VisitMaternity | null {
  seedSample()
  if (who) S.visits.set(encounterId, { ...who, patientId: samplePid(who.patientId) })
  const w = S.visits.get(encounterId)
  if (!w) return null
  const limit = Date.now() - 70 * 86_400_000
  const born = S.births
    .flatMap((b) => b.babies.map((k) => ({ b, k })))
    .find((x) => x.k.patientId === w.patientId)
  return copy({
    patientId: w.patientId,
    sex: w.sex ?? 'unknown',
    birthDate: w.birthDate ?? null,
    visitOpen: true,
    pregnancy:
      S.pregnancies.find((g) => g.patientId === w.patientId && g.status === 'open') ?? null,
    birth: S.births.find((b) => b.encounterId === encounterId) ?? null,
    recent:
      S.births
        .filter(
          (b) =>
            b.motherId === w.patientId &&
            b.encounterId !== encounterId &&
            b.deliveredAt &&
            new Date(b.deliveredAt).getTime() > limit,
        )
        .sort((a, b) => (b.deliveredAt ?? '').localeCompare(a.deliveredAt ?? ''))[0] ?? null,
    bornHere: born ? { newbornId: born.k.id, birth: born.b } : null,
  })
}

// ---------------------------------------------------------------- reading
const VISIT_KEY = (encounterId: string) => ['visit', encounterId, 'maternity'] as const
const BOARD_KEY = ['maternity', 'board'] as const

/** What a visit shows of maternity (null: nothing to show, or a database before 0265). */
export function useVisitMaternity(encounterId: string, enabled: boolean, sample?: SampleWho) {
  return useQuery({
    queryKey: VISIT_KEY(encounterId),
    enabled: enabled && !!encounterId,
    queryFn: async (): Promise<VisitMaternity | null> => {
      if (!supabase) return sampleVisit(encounterId, sample)
      const { data, error } = await supabase.rpc('visit_maternity', { p_encounter_id: encounterId })
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return (data as VisitMaternity | null) ?? null
    },
  })
}

/** The Maternity page: who is in labour or just gave birth, the pregnancies followed, the babies. */
export function useMaternityBoard(enabled = true) {
  return useQuery({
    queryKey: BOARD_KEY,
    enabled,
    refetchInterval: 60_000,
    queryFn: async (): Promise<MaternityBoard | null> => {
      if (!supabase) {
        seedSample()
        const limit = Date.now() - 70 * 86_400_000
        return copy({
          births: S.births.filter((b) => b.status !== 'closed' && b.visitOpen),
          pregnancies: S.pregnancies
            .filter((g) => g.status === 'open')
            .sort((a, b) => (a.edd ?? '9').localeCompare(b.edd ?? '9')),
          babies: S.births.flatMap((b) =>
            b.babies
              .filter(
                (k) =>
                  k.outcome === 'alive' &&
                  (k.leftAs ?? 'home') === 'home' &&
                  k.patientId &&
                  new Date(k.bornAt).getTime() > limit,
              )
              .map((k) => ({
                newbornId: k.id,
                number: k.number,
                patientId: k.patientId!,
                name: k.name ?? '',
                fileNumber: k.fileNumber ?? '',
                bornAt: k.bornAt,
                sex: k.sex,
                weightG: k.weightG,
                leftAs: k.leftAs,
                mother: b.mother,
                motherId: b.motherId,
                phone: b.motherPhone,
                visits: k.visits,
              })),
          ),
        })
      }
      const { data, error } = await supabase.rpc('maternity_board')
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return (data as MaternityBoard | null) ?? null
    },
  })
}

/** The births of a period (Kigali days of the birth), newest first, each with its babies. */
export async function fetchBirths(from: string, to: string): Promise<Birth[]> {
  if (!supabase) {
    seedSample()
    return copy(
      S.births
        .filter(
          (b) =>
            b.deliveredLocal &&
            b.deliveredLocal.slice(0, 10) >= from &&
            b.deliveredLocal.slice(0, 10) <= to,
        )
        .sort((a, b) => (b.deliveredAt ?? '').localeCompare(a.deliveredAt ?? '')),
    )
  }
  const { data, error } = await supabase.rpc('maternity_register', { p_from: from, p_to: to })
  if (error) throw apiError(error)
  return (data as Birth[] | null) ?? []
}

/** The antenatal contacts of a period, newest first. */
export async function fetchAncContacts(from: string, to: string): Promise<AncRow[]> {
  if (!supabase) {
    seedSample()
    return copy(
      S.pregnancies
        .flatMap((g) =>
          g.contacts.map((c) => ({
            id: c.id,
            no: c.no,
            at: c.at,
            weeks: c.weeks,
            nextOn: c.nextOn,
            details: c.details,
            by: c.by,
            pregnancy: g.number,
            lmp: g.lmp,
            edd: g.edd,
            pregnancyDetails: g.details,
            patientId: g.patientId,
            patient: g.patient,
            fileNumber: g.fileNumber,
            birthDate: g.birthDate,
            phone: g.phone,
          })),
        )
        .filter((c) => c.at.slice(0, 10) >= from && c.at.slice(0, 10) <= to)
        .sort((a, b) => b.at.localeCompare(a.at)),
    )
  }
  const { data, error } = await supabase.rpc('anc_register', { p_from: from, p_to: to })
  if (error) throw apiError(error)
  return (data as AncRow[] | null) ?? []
}

/** One birth, for its papers printed again from a file or a register. */
export async function fetchBirth(birthId: string): Promise<Birth | null> {
  if (!supabase) {
    seedSample()
    return copy(S.births.find((b) => b.id === birthId) ?? null)
  }
  const { data, error } = await supabase.rpc('birth_record', { p_birth_id: birthId })
  if (error) throw apiError(error)
  return (data as Birth | null) ?? null
}

/** On a patient's file: a baby's mother, a mother's children born at the clinic. */
export function usePatientFamily(patientId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['patient', patientId, 'family'],
    enabled: enabled && !!patientId,
    staleTime: 60_000,
    queryFn: async (): Promise<PatientFamily | null> => {
      if (!supabase) {
        seedSample()
        const all = S.births.flatMap((b) => b.babies.map((k) => ({ b, k })))
        const mine = all.find((x) => x.k.patientId === patientId)
        return copy({
          born: mine
            ? {
                newbornId: mine.k.id,
                number: mine.k.number,
                birthId: mine.b.id,
                bornAt: mine.k.bornAt,
                weightG: mine.k.weightG,
                regNo: mine.k.regNo,
                motherId: mine.b.motherId,
                mother: mine.b.mother,
                motherFileNumber: mine.b.fileNumber,
              }
            : null,
          children: all
            .filter((x) => x.b.motherId === patientId)
            .map((x) => ({
              newbornId: x.k.id,
              number: x.k.number,
              birthId: x.b.id,
              bornAt: x.k.bornAt,
              outcome: x.k.outcome,
              sex: x.k.sex,
              weightG: x.k.weightG,
              patientId: x.k.patientId,
              name: x.k.name,
              fileNumber: x.k.fileNumber,
            })),
          mayOpen: true,
        })
      }
      const { data, error } = await supabase.rpc('patient_family', { p_patient_id: patientId })
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return (data as PatientFamily | null) ?? null
    },
  })
}

// ---------------------------------------------------------------- writing
export function useMaternityActions(encounterId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: VISIT_KEY(encounterId) })
    void qc.invalidateQueries({ queryKey: ['maternity'] })
    void qc.invalidateQueries({ queryKey: ['patient'] })
  }
  const who = () => S.visits.get(encounterId)
  const by = () => who()?.by ?? SAMPLE_ATTENDANT.name

  /** A pregnancy opened (no id) or corrected. */
  const savePregnancy = useMutation({
    mutationFn: async (i: { patientId: string; id: string | null; details: MatValues }) => {
      const d = cleanMat(i.details)
      if (!supabase) {
        seedSample()
        const lmp = typeof d.lmp === 'string' ? d.lmp : null
        const edd = typeof d.edd === 'string' ? d.edd : lmp ? addDays(lmp, 280) : null
        const rest = without(d, ['lmp', 'edd'])
        if (i.id) {
          const g = sPregnancy(i.id)
          Object.assign(g, { lmp, edd, details: rest })
          return copy(g)
        }
        const patientId = samplePid(i.patientId)
        if (S.pregnancies.some((g) => g.patientId === patientId && g.status === 'open'))
          throw refuse('mat_open')
        const w = who()
        const g: Pregnancy = {
          id: rowId('prg'),
          number: no('PRG', ++S.seq.prg),
          patientId,
          patient: w?.patient ?? '',
          fileNumber: w?.fileNumber ?? '',
          phone: w?.phone ?? null,
          birthDate: w?.birthDate ?? null,
          lmp,
          edd,
          details: rest,
          status: 'open',
          endedOn: null,
          endReason: null,
          openedAt: new Date().toISOString(),
          openedBy: by(),
          contacts: [],
        }
        S.pregnancies.push(g)
        return copy(g)
      }
      const { data, error } = await supabase.rpc('save_pregnancy', {
        p_patient_id: i.patientId,
        p_id: i.id,
        p_details: d,
      })
      if (error) throw apiError(error)
      return data as Pregnancy
    },
    onSuccess: refresh,
  })

  /** A pregnancy that is over without a birth at the clinic. */
  const endPregnancy = useMutation({
    mutationFn: async (i: { id: string; reason: PregnancyEnd; on: string | null }) => {
      if (!supabase) {
        const g = sPregnancy(i.id)
        Object.assign(g, { status: 'ended', endReason: i.reason, endedOn: i.on ?? todayKigali() })
        return copy(g)
      }
      const { data, error } = await supabase.rpc('end_pregnancy', {
        p_id: i.id,
        p_reason: i.reason,
        p_on: i.on,
      })
      if (error) throw apiError(error)
      return data as Pregnancy
    },
    onSuccess: refresh,
  })

  /** An antenatal contact, written on this visit (no id) or corrected. */
  const saveContact = useMutation({
    mutationFn: async (i: { pregnancyId: string; id: string | null; details: MatValues }) => {
      const d = cleanMat(i.details)
      if (!supabase) {
        const g = sPregnancy(i.pregnancyId)
        const atLocal = typeof d.at === 'string' ? d.at : nowKigali()
        const typed = numOf(d.weeks)
        const weeks =
          typed ??
          (g.lmp
            ? Math.round(
                ((Date.parse(atLocal.slice(0, 10)) - Date.parse(g.lmp)) / 604_800_000) * 10,
              ) / 10
            : null)
        const row = {
          at: toIso(atLocal),
          atLocal,
          weeks,
          nextOn: typeof d.nextOn === 'string' ? d.nextOn : null,
          details: without(d, ['at', 'nextOn', 'weeks']),
        }
        const old = i.id ? g.contacts.find((c) => c.id === i.id) : null
        if (old) Object.assign(old, row)
        else
          g.contacts.push({
            id: rowId('anc'),
            no: g.contacts.length + 1,
            encounterId,
            by: by(),
            ...row,
          })
        return copy(g)
      }
      const { data, error } = await supabase.rpc('save_anc_contact', {
        p_pregnancy_id: i.pregnancyId,
        p_encounter_id: encounterId,
        p_id: i.id,
        p_details: d,
      })
      if (error) throw apiError(error)
      return data as Pregnancy
    },
    onSuccess: refresh,
  })

  /** The woman is admitted for the birth on this visit. */
  const openBirth = useMutation({
    mutationFn: async (i: { details: MatValues }) => {
      const d = cleanMat(i.details)
      if (!supabase) {
        seedSample()
        const w = who()
        if (!w) throw refuse('mat_missing')
        if (S.births.some((b) => b.encounterId === encounterId)) throw refuse('mat_twice')
        const g = S.pregnancies.find((x) => x.patientId === w.patientId && x.status === 'open')
        const local = typeof d.admittedAt === 'string' ? d.admittedAt : nowKigali()
        const b: Birth = {
          id: rowId('dlv'),
          number: no('DLV', ++S.seq.dlv),
          encounterId,
          visitReference: null,
          visitOpen: true,
          motherId: w.patientId,
          mother: w.patient,
          fileNumber: w.fileNumber,
          motherBirthDate: w.birthDate ?? null,
          motherPhone: w.phone ?? null,
          motherDoc: null,
          pregnancyId: g?.id ?? null,
          pregnancy: g
            ? {
                number: g.number,
                lmp: g.lmp,
                edd: g.edd,
                details: g.details,
                contacts: g.contacts.length,
              }
            : null,
          admittedAt: toIso(local),
          admittedLocal: local,
          admission: without(d, ['admittedAt']),
          status: 'labour',
          deliveredAt: null,
          deliveredLocal: null,
          mode: null,
          weeks: numOf(d.weeks),
          attendantId: null,
          attendant: null,
          delivery: {},
          motherLeft: null,
          motherLeftAt: null,
          recordedBy: by(),
          babies: [],
          exams: [],
          checks: [],
          billLines: [
            { id: rowId('line'), description: 'Labor monitoring', quantity: 1, forNewbornId: null },
            {
              id: rowId('line'),
              description: 'Post partum care to the newborn',
              quantity: 1,
              forNewbornId: null,
            },
          ],
          billNumber: null,
          billTotal: null,
          insurer: null,
        }
        S.births.push(b)
        return copy(b)
      }
      const { data, error } = await supabase.rpc('open_birth', {
        p_encounter_id: encounterId,
        p_details: d,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  /** The admission corrected, or the birth itself written or corrected (either may be left out). */
  const saveBirth = useMutation({
    mutationFn: async (i: {
      id: string
      admission?: MatValues
      delivery?: MatValues
      /** Sample mode: the attendant's name. */
      attendantName?: string
    }) => {
      const a = i.admission ? cleanMat(i.admission) : null
      const d = i.delivery ? cleanMat(i.delivery) : null
      if (!supabase) {
        const b = sBirth(i.id)
        if (a) {
          const local = typeof a.admittedAt === 'string' ? a.admittedAt : b.admittedLocal
          Object.assign(b, {
            admission: without(a, ['admittedAt']),
            admittedLocal: local,
            admittedAt: toIso(local),
            weeks: numOf(a.weeks) ?? b.weeks,
          })
        }
        if (d) {
          if (typeof d.deliveredAt !== 'string' || typeof d.mode !== 'string')
            throw refuse('mat_when_how')
          const id = typeof d.attendantId === 'string' ? d.attendantId : (b.attendantId ?? 'me')
          Object.assign(b, {
            delivery: without(d, ['deliveredAt', 'mode', 'attendantId']),
            deliveredLocal: d.deliveredAt,
            deliveredAt: toIso(d.deliveredAt),
            mode: d.mode,
            attendantId: id,
            attendant: { ...SAMPLE_ATTENDANT, id, name: i.attendantName ?? by() },
            status: b.status === 'labour' ? 'delivered' : b.status,
          })
          const g = S.pregnancies.find((x) => x.id === b.pregnancyId)
          if (g && g.status === 'open')
            Object.assign(g, {
              status: 'ended',
              endReason: 'born_here',
              endedOn: d.deliveredAt.slice(0, 10),
            })
        }
        return copy(b)
      }
      const { data, error } = await supabase.rpc('save_birth', {
        p_id: i.id,
        p_admission: a,
        p_delivery: d,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  /** A baby of the birth written (no id) or corrected. */
  const saveNewborn = useMutation({
    mutationFn: async (i: { birthId: string; id: string | null; details: MatValues }) => {
      const d = cleanMat(i.details)
      if (!supabase) {
        const b = sBirth(i.birthId)
        if (!b.deliveredLocal) throw refuse('mat_when_how')
        const local = typeof d.bornAt === 'string' ? d.bornAt : b.deliveredLocal
        const outcome = (typeof d.outcome === 'string' ? d.outcome : 'alive') as BabyOutcome
        const typed = {
          outcome,
          sex: (typeof d.sex === 'string' ? d.sex : 'unknown') as Baby['sex'],
          bornLocal: local,
          bornAt: toIso(local),
          weightG: numOf(d.weightG),
          lengthCm: numOf(d.lengthCm),
          headCm: numOf(d.headCm),
          apgar1: numOf(d.apgar1),
          apgar5: numOf(d.apgar5),
          apgar10: numOf(d.apgar10),
          details: without(d, [
            'bornAt',
            'outcome',
            'sex',
            'weightG',
            'lengthCm',
            'headCm',
            'apgar1',
            'apgar5',
            'apgar10',
          ]),
        }
        let k = i.id ? b.babies.find((x) => x.id === i.id) : undefined
        if (k) Object.assign(k, typed)
        else {
          const seq = b.babies.length + 1
          k = {
            id: rowId('bir'),
            number: no('BIR', ++S.seq.bir),
            seq,
            patientId: null,
            name: null,
            fileNumber: null,
            leftAs: null,
            leftAt: null,
            regNo: null,
            regOn: null,
            visits: [],
            ...typed,
          }
          b.babies.push(k)
        }
        if (k.outcome === 'alive' && !k.patientId) {
          k.patientId = `p-baby-${S.seq.bir + 1}`
          k.name = `Baby of ${b.mother}${k.seq > 1 ? ` (${k.seq})` : ''}`
          k.fileNumber = `MMC-0009${String(S.seq.bir + 1).padStart(2, '0')}`
        }
        return copy(b)
      }
      const { data, error } = await supabase.rpc('save_newborn', {
        p_birth_id: i.birthId,
        p_id: i.id,
        p_details: d,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  /** A line of the labour written (no id) or corrected. */
  const saveExam = useMutation({
    mutationFn: async (i: { birthId: string; id: string | null; details: MatValues }) => {
      const d = cleanMat(i.details)
      if (!supabase) {
        const b = sBirth(i.birthId)
        const local = typeof d.at === 'string' ? d.at : nowKigali()
        const rest = without(d, ['at'])
        if (Object.keys(rest).length === 0) throw refuse('mat_empty')
        const old = i.id ? b.exams.find((x) => x.id === i.id) : null
        if (old) Object.assign(old, { at: toIso(local), atLocal: local, details: rest })
        else
          b.exams.push({
            id: rowId('lab'),
            at: toIso(local),
            atLocal: local,
            details: rest,
            by: by(),
          })
        b.exams.sort((x, y) => x.at.localeCompare(y.at))
        return copy(b)
      }
      const { data, error } = await supabase.rpc('save_labour_exam', {
        p_birth_id: i.birthId,
        p_id: i.id,
        p_details: d,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  /** A round, a leaving check or a visit after birth, for the mother (no newbornId) or a baby. */
  const saveCheck = useMutation({
    mutationFn: async (i: {
      birthId: string
      newbornId: string | null
      id: string | null
      kind: CheckKind
      details: MatValues
    }) => {
      const d = cleanMat(i.details)
      if (!supabase) {
        const b = sBirth(i.birthId)
        const local = typeof d.at === 'string' ? d.at : nowKigali()
        const visitNo = i.kind === 'visit' ? numOf(d.visitNo) : null
        const rest = without(d, ['at', 'visitNo'])
        const left = typeof d.leftAs === 'string' ? (d.leftAs as LeftAs) : null
        if (i.kind === 'leaving' && !left) throw refuse('mat_left')
        if (Object.keys(rest).length === 0) throw refuse('mat_empty')
        const old = i.id ? b.checks.find((x) => x.id === i.id) : null
        if (old) Object.assign(old, { at: toIso(local), atLocal: local, details: rest, visitNo })
        else
          b.checks.push({
            id: rowId('chk'),
            newbornId: i.newbornId,
            kind: i.kind,
            visitNo,
            at: toIso(local),
            atLocal: local,
            details: rest,
            encounterId,
            by: by(),
          })
        const k = b.babies.find((x) => x.id === i.newbornId)
        if (i.kind === 'visit' && k && visitNo && !k.visits.includes(visitNo))
          k.visits = [...k.visits, visitNo].sort()
        if (i.kind === 'leaving') {
          if (k) Object.assign(k, { leftAs: left, leftAt: toIso(local) })
          else Object.assign(b, { motherLeft: left, motherLeftAt: toIso(local) })
          if (
            b.status === 'delivered' &&
            b.motherLeft &&
            b.babies.every((x) => x.outcome !== 'alive' || x.leftAs)
          )
            b.status = 'closed'
        }
        return copy(b)
      }
      const { data, error } = await supabase.rpc('save_postnatal_check', {
        p_birth_id: i.birthId,
        p_newborn_id: i.newbornId,
        p_id: i.id,
        p_kind: i.kind,
        p_encounter_id: encounterId,
        p_details: d,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  /** The number the civil registry gave the child ('' takes it off). */
  const setRegistration = useMutation({
    mutationFn: async (i: { newbornId: string; number: string; on: string | null }) => {
      if (!supabase) {
        const b = S.births.find((x) => x.babies.some((k) => k.id === i.newbornId))
        if (!b) throw refuse('mat_missing')
        const k = b.babies.find((x) => x.id === i.newbornId)!
        k.regNo = i.number.trim() || null
        k.regOn = k.regNo ? (i.on ?? todayKigali()) : null
        return copy(b)
      }
      const { data, error } = await supabase.rpc('set_newborn_registration', {
        p_newborn_id: i.newbornId,
        p_number: i.number,
        p_on: i.on,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  /** Which lines of the mother's bill are for this baby. */
  const setBillLines = useMutation({
    mutationFn: async (i: { newbornId: string; lineIds: string[] }) => {
      if (!supabase) {
        const b = S.births.find((x) => x.babies.some((k) => k.id === i.newbornId))
        if (!b) throw refuse('mat_missing')
        for (const l of b.billLines) {
          if (i.lineIds.includes(l.id)) l.forNewbornId = i.newbornId
          else if (l.forNewbornId === i.newbornId) l.forNewbornId = null
        }
        return copy(b)
      }
      const { data, error } = await supabase.rpc('set_newborn_bill_lines', {
        p_newborn_id: i.newbornId,
        p_line_ids: i.lineIds,
      })
      if (error) throw apiError(error)
      return data as Birth
    },
    onSuccess: refresh,
  })

  return {
    setBillLines,
    savePregnancy,
    endPregnancy,
    saveContact,
    openBirth,
    saveBirth,
    saveNewborn,
    saveExam,
    saveCheck,
    setRegistration,
  }
}
