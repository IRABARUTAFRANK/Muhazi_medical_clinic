import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Triage } from '@mmc/shared'
import { apiError, isMissingFunction, sampleRefusal } from './errors'
import {
  sampleAccess,
  sampleGranted,
  sampleVisitView,
  type PatientAccess,
  type SafetySummary,
  type VisitView,
} from './privacy'
import { isRoomStore, sampleIsManager, sampleStock } from './stock'
import { sampleDoseOf } from './sample-dose'
import { itemDoseFromRow, type ItemDose } from '@/lib/dose'
import { sampleVisitNurseOrders, type NurseOrder } from './nurse-orders'
import { supabase } from '@/lib/supabase'
import { useSession } from '@/store/session'
import type { Sex, Station } from '@/lib/api/visits'
import { withDefaults, type BuiltinStates } from '@/lib/patient-rules'
import { isDoctorUser } from '@/lib/roles'
import { cleanDefinitiveSave, dxKey } from '@/lib/diagnosis-outcome'

/**
 * The patient register and the patient file. Every patient the clinic registers stays in
 * `patient` for good; `patients_list()` searches and pages it, `patient_file()` returns one
 * patient with visits, vitals, diagnoses and bills, `update_patient()` edits the file.
 * The clinical record of a visit (diagnoses, notes, prescriptions, orders) is read with
 * `visit_clinical()` and written with `add_diagnosis()`, `add_clinical_note()`, `prescribe()`,
 * `order_test()` and `finish_visit()`.
 *
 * 0088 (privacy): patient_file and visit_clinical return only what the reader's level allows
 * (see ./privacy.ts): a visit the reader may not see comes with `private: true` and no clinical
 * content; the file carries `access`, the safety `summary` and `safetyHidden`.
 */

/** A staff member as a printed document names them (0084): prescriber, result author. */
export interface DocPerson {
  id: string
  name: string
  role: string
  /** Specialty or title ("General practitioner", "Midwife"). */
  specialty: string | null
  /** Professional council number; null = not recorded (the document prints a ruled blank). */
  registrationNo: string | null
  /** The council (RMDC, NCNM, NPC, RAHPC…). */
  registrationBody: string | null
}

/**
 * The patient details a printed document needs (0084). For a visit: that visit's insurer (none
 * for cash) and the weight measured then (else within the 90 days before); for the patient file:
 * the current insurance and the last weight.
 */
export interface DocPatient {
  /** yyyy-mm-dd. */
  birthDate: string | null
  ageEstimated?: boolean
  sex: Sex
  phone: string | null
  /** Known allergies (free text); null = none known or not recorded (see allergiesNone). */
  allergies: string | null
  /** "No known allergies" was recorded by a nurse or doctor. */
  allergiesNone: boolean
  bloodGroup: string | null
  /** Insurer name; null = cash / none. */
  insurer: string | null
  insurerType?: string | null
  memberNo: string | null
  /** The insurer's cover in percent (the plan). */
  coveragePct: number | null
  weightKg: number | null
  /** When that weight was measured. */
  weightAt: string | null
}

/** The visit as a document prints it (0084). */
export interface DocVisit {
  id: string
  /** V-YYYY-NNNNNN: the medical report prints MR-{reference}. */
  reference: string | null
  at: string
  status: string
  closedAt: string | null
  /** The service chosen at registration (consultation, dental…). */
  service: string | null
  /** The department the patient was last sent to. */
  department: string | null
  referredBy: string | null
  /** 0125: finished with no diagnosis found, and why. */
  noDiagnosis?: NoDiagnosis | null
  /** 0125: the next booking (the one made from this visit first), printed on the documents. */
  nextAppointment?: NextAppointment | null
}

/** Why a visit was finished without a diagnosis (0125). */
export const NO_DIAGNOSIS_KINDS = [
  'no_disease',
  'check_up',
  'results_pending',
  'referred',
  'other',
] as const
export type NoDiagnosisKind = (typeof NO_DIAGNOSIS_KINDS)[number]
export interface NoDiagnosis {
  kind: NoDiagnosisKind
  note: string | null
  at: string | null
  by: string | null
}
export interface NextAppointment {
  id: string
  at: string
  status: string
  with: string | null
  title: string | null
  reason: string | null
  fromThisVisit: boolean
}

/** Sample mode: the reason no diagnosis was found, per visit. */
const sampleNoDx = new Map<string, NoDiagnosis>()
/** Sample mode: the next appointment booked from a visit (lib/api/follow-up.ts writes it). */
export const sampleNextAppointment = new Map<string, NextAppointment>()

/**
 * The allergy text the document builders take: the allergies, "none" when "no known allergies"
 * was recorded, null when nothing was recorded.
 */
export const allergiesForDoc = (
  p: { allergies?: string | null; allergiesNone?: boolean | null } | null | undefined,
): string | null => (p?.allergies?.trim() ? p.allergies : p?.allergiesNone ? 'none' : null)

/** The printed prescription's number (0084, prescription_number). */
export interface PrescriptionNumber {
  /** RX-YYYY-NNNNNN. */
  number: string
  issuedAt: string
  issuedBy: string | null
  /** The prescription lines it covers. */
  lineIds: string[]
  /** A new number (a line was added since the last one printed). */
  isNew: boolean
  /** Who wrote the lines for the pharmacy (else the first line), with the registration. */
  prescriber: DocPerson | null
}

export interface PatientRow {
  id: string
  fileNumber: string
  surname: string
  givenNames: string
  sex: Sex
  birthDate: string | null
  phone: string | null
  sector: string | null
  registeredAt: string
  lastVisitAt: string | null
  visits: number
  openEncounterId: string | null
  balanceDue: number
  flags: Record<string, unknown>
  hasAllergies: boolean
}

export interface PatientRecord {
  id: string
  file_number: string
  surname: string
  given_names: string
  sex: Sex
  birth_date: string | null
  age_estimated: boolean
  national_id: string | null
  /** Why there is no national ID (child, not issued yet, foreign national), if so. */
  no_national_id?: 'child' | 'not_issued' | 'foreigner' | null
  /** 0108: the ID document (null before: a national ID); a passport or other ID's number. */
  id_type?: 'national_id' | 'passport' | 'other' | null
  id_number?: string | null
  /** 0108: e-mail, province (code, see patient-rules PROVINCES) and marital status. */
  email?: string | null
  province?: string | null
  marital_status?: string | null
  phone_1: string | null
  phone_2: string | null
  preferred_channel: string
  language: string
  district: string | null
  sector: string | null
  cell: string | null
  village: string | null
  ubudehe_category: number | null
  occupation: string | null
  emergency_name: string | null
  emergency_phone: string | null
  blood_group: string | null
  allergies: string | null
  /** "No known allergies" recorded (0084; absent before). */
  allergies_none?: boolean
  notes: string | null
  flags: Record<string, unknown>
  /** Values of the clinic's custom fields and one-off fields, label → value. */
  extra: Record<string, string>
  created_at: string
}

/** A field the manager added to every patient file (setting `patient.fields`). */
export interface PatientFieldDef {
  key: string
  label: string
  type: 'text' | 'number' | 'date' | 'choice' | 'yesno'
  options?: string[]
  /** Medical: shown only to whoever treats the patient now and full-history readers (privacy). */
  private?: boolean
  /** 0108: asked at registration and needed on every file (the list's order is the forms' order). */
  required?: boolean
}

export interface PatientVisit {
  id: string
  /** V-YYYY-NNNNNN (0084; absent before). */
  reference?: string | null
  arrivedAt: string
  status: 'open' | 'closed'
  type: string
  triage: Triage | null
  triageReason: string | null
  practitioner: string | null
  stations: Station[]
  currentStation: Station | null
  /** The definitive primary diagnosis (0127: never a differential). */
  diagnosis: string | null
  /** 0127: the chief complaint (step 1), when the reader may see the visit's record. */
  complaint?: string | null
  total: number | null
  balance: number | null
  billStatus: string | null
  closedAt: string | null
  /** 0088: the reader may not see this visit's clinical record (diagnosis, triage reason null). */
  private?: boolean
  /** 0088: how the reader sees it ('visit' today's, 'own' treated it, 'manager', 'head'…). */
  view?: VisitView | null
}
export interface PatientVital {
  encounterId: string
  code: string
  value: number | null
  text: string | null
  unit: string | null
  at: string
  by: string | null
}
export interface PatientCondition {
  id: string
  encounterId: string
  text: string
  icd10: string | null
  type: 'primary' | 'secondary'
  provisional: boolean
  /** 0127: step 3 (possible) or step 5 (definitive). */
  stage?: DiagnosisStage
  /** 0192: a definitive diagnosis ticked in step 5: the possible diagnosis it confirms. */
  differentialId?: string | null
  /** 0192: a possible diagnosis the doctor saved unticked in step 5. */
  notConfirmed?: boolean
  at: string
  by: string | null
}
export interface PatientBill {
  invoiceId: string
  encounterId: string
  number: string | null
  status: string
  total: number
  patientShare: number
  insurerShare: number
  balance: number
  payer: string | null
  at: string
}
export interface PatientFile {
  patient: PatientRecord
  visits: PatientVisit[]
  vitals: PatientVital[]
  conditions: PatientCondition[]
  bills: PatientBill[]
  /** What the printed history needs: insurer, member number, last weight… (0084; absent before). */
  document?: DocPatient | null
  /**
   * 0088: what the reader may see and ask for. Absent on an older database (everything visible).
   */
  access?: PatientAccess
  /** 0088: the safety summary, from level 2 (treating now); null at level 1. */
  summary?: SafetySummary | null
  /**
   * 0088: level 1. patient.allergies, allergies_none, blood_group and notes come null and are
   * not the real values: do not show them as "none"; the database ignores them if sent empty.
   */
  safetyHidden?: boolean
  /**
   * The manager's private ("medical") extra fields that hold a value, keys only, at every
   * level: at level 1 the values are not sent, so this says which are already recorded (locked)
   * and which are still empty (reception may fill them in). Absent on an older database.
   */
  extra_filled?: string[]
}

// ---------------------------------------------------------------- sample data
const sampleRows: PatientRow[] = [
  {
    id: 'p-1',
    fileNumber: 'MMC-000124',
    surname: 'Mukamana',
    givenNames: 'Alice',
    sex: 'female',
    birthDate: '1995-03-12',
    phone: '0788123456',
    sector: 'Kiramuruzi',
    registeredAt: '2026-10-02T08:10:00Z',
    lastVisitAt: '2026-10-15T09:20:00Z',
    visits: 3,
    openEncounterId: null,
    balanceDue: 0,
    flags: {},
    hasAllergies: true,
  },
  {
    id: 'p-2',
    fileNumber: 'MMC-000131',
    surname: 'Habimana',
    givenNames: 'Eric',
    sex: 'male',
    birthDate: '2018-07-01',
    phone: '0722987654',
    sector: 'Kiramuruzi',
    registeredAt: '2026-10-10T10:00:00Z',
    lastVisitAt: '2026-10-17T07:50:00Z',
    visits: 1,
    openEncounterId: 'e-1',
    balanceDue: 8000,
    flags: {},
    hasAllergies: false,
  },
  {
    id: 'p-3',
    fileNumber: 'MMC-000140',
    surname: 'Niyonzima',
    givenNames: 'Jean Bosco',
    sex: 'male',
    birthDate: '1972-01-20',
    phone: '0733111222',
    sector: 'Rugarama',
    registeredAt: '2026-09-21T11:30:00Z',
    lastVisitAt: '2026-10-12T14:00:00Z',
    visits: 5,
    openEncounterId: null,
    balanceDue: 0,
    flags: { vip: true },
    hasAllergies: false,
  },
]
/** Sample-mode files, kept so edits made in the UI survive a refetch. */
const sampleFileCache = new Map<string, PatientFile>()
const sampleFile = (id: string): PatientFile => {
  const cached = sampleFileCache.get(id)
  if (cached) return cached
  const built = buildSampleFile(id)
  sampleFileCache.set(id, built)
  return built
}
/** Sample insurance and weight per patient (p-1 insured, p-2 a child, p-3 cash). */
const SAMPLE_DOC: Record<
  string,
  { insurer: string | null; memberNo: string | null; pct: number | null; kg: number; none: boolean }
> = {
  'p-1': { insurer: 'RSSB (RAMA)', memberNo: '1234567', pct: 85, kg: 62, none: false },
  'p-2': {
    insurer: 'Mutuelle de santé (CBHI)',
    memberNo: '01-0412-07731',
    pct: 90,
    kg: 21.5,
    none: false,
  },
  'p-3': { insurer: null, memberNo: null, pct: null, kg: 78, none: true },
}
/** The sample patient's document details. */
const sampleDocPatient = (r: PatientRow): DocPatient => {
  const d = SAMPLE_DOC[r.id] ?? SAMPLE_DOC['p-1']!
  return {
    birthDate: r.birthDate,
    ageEstimated: false,
    sex: r.sex,
    phone: r.phone,
    allergies: r.hasAllergies ? 'Penicillin (rash)' : null,
    allergiesNone: !r.hasAllergies && d.none,
    bloodGroup: 'O+',
    insurer: d.insurer,
    insurerType: d.insurer ? (d.insurer.startsWith('RSSB') ? 'rssb_rama' : 'cbhi') : null,
    memberNo: d.memberNo,
    coveragePct: d.pct,
    weightKg: d.kg,
    weightAt: r.lastVisitAt ?? r.registeredAt,
  }
}
const buildSampleFileBase = (id: string): PatientFile => {
  const r = sampleRows.find((x) => x.id === id) ?? sampleRows[0]!
  const doc = sampleDocPatient(r)
  return {
    document: doc,
    patient: {
      id: r.id,
      file_number: r.fileNumber,
      surname: r.surname,
      given_names: r.givenNames,
      sex: r.sex,
      birth_date: r.birthDate,
      age_estimated: false,
      national_id: null,
      phone_1: r.phone,
      phone_2: null,
      preferred_channel: 'sms',
      language: 'kin',
      district: 'Gatsibo',
      sector: r.sector,
      cell: null,
      village: null,
      ubudehe_category: 3,
      occupation: null,
      emergency_name: null,
      emergency_phone: null,
      blood_group: 'O+',
      allergies: r.hasAllergies ? 'Penicillin (rash)' : null,
      allergies_none: doc.allergiesNone,
      notes: null,
      flags: r.flags,
      extra:
        r.id === 'p-1'
          ? {
              next_of_kin: 'Mukamana Jeanne (sister)',
              church: 'ADEPR Kiramuruzi',
              'Insurance card no.': 'RSSB 1234567',
            }
          : {},
      created_at: r.registeredAt,
    },
    visits: [
      {
        id: r.openEncounterId ?? 'e-9',
        reference: `V-2026-${String(100 + sampleRows.indexOf(r)).padStart(6, '0')}`,
        arrivedAt: r.lastVisitAt ?? r.registeredAt,
        status: r.openEncounterId ? 'open' : 'closed',
        type: 'opd',
        triage: 'yellow',
        triageReason: null,
        practitioner: 'Dr. Mukamana Béatrice',
        stations: ['triage', 'consultation', 'laboratory', 'cashier'],
        currentStation: r.openEncounterId ? 'consultation' : null,
        diagnosis: 'Malaria (uncomplicated)',
        complaint: 'Fever and headache for 3 days',
        total: 18300,
        balance: r.balanceDue,
        billStatus: r.openEncounterId ? 'draft' : 'posted',
        closedAt: r.openEncounterId ? null : r.lastVisitAt,
      },
    ],
    vitals: [
      {
        encounterId: 'e-9',
        code: 'bp_sys',
        value: 128,
        text: null,
        unit: 'mmHg',
        at: r.lastVisitAt ?? r.registeredAt,
        by: 'Nyirahabimana Chantal',
      },
      {
        encounterId: 'e-9',
        code: 'weight',
        value: doc.weightKg,
        text: null,
        unit: 'kg',
        at: r.lastVisitAt ?? r.registeredAt,
        by: 'Nyirahabimana Chantal',
      },
      {
        encounterId: 'e-9',
        code: 'temp',
        value: 38.2,
        text: null,
        unit: '°C',
        at: r.lastVisitAt ?? r.registeredAt,
        by: 'Nyirahabimana Chantal',
      },
    ],
    conditions: [
      {
        id: 'c-1',
        encounterId: 'e-9',
        text: 'Malaria (uncomplicated)',
        icd10: 'B54',
        type: 'primary',
        provisional: false,
        // 0192: ticked in step 5 from the possible diagnoses
        stage: 'definitive',
        differentialId: 'c-1dd',
        at: r.lastVisitAt ?? r.registeredAt,
        by: 'Dr. Mukamana Béatrice',
      },
      {
        id: 'c-1dd',
        encounterId: 'e-9',
        text: 'Malaria (uncomplicated)',
        icd10: 'B54',
        type: 'secondary',
        provisional: true,
        stage: 'differential',
        at: r.lastVisitAt ?? r.registeredAt,
        by: 'Dr. Mukamana Béatrice',
      },
      {
        id: 'c-1dd2',
        encounterId: 'e-9',
        text: 'Typhoid fever',
        icd10: 'A01.0',
        type: 'secondary',
        provisional: true,
        stage: 'differential',
        // 0192: left unticked when step 5 was saved
        notConfirmed: true,
        at: r.lastVisitAt ?? r.registeredAt,
        by: 'Dr. Mukamana Béatrice',
      },
    ],
    bills: [
      {
        invoiceId: 'i-1',
        encounterId: 'e-9',
        number: 'INV-2026-000012',
        status: 'posted',
        total: 18300,
        patientShare: 18300,
        insurerShare: 0,
        balance: r.balanceDue,
        payer: doc.insurer,
        at: r.lastVisitAt ?? r.registeredAt,
      },
    ],
  }
}

/** Habimana Eric (p-2, here today) also came in August: a past visit to show the privacy rules. */
const buildSampleFile = (id: string): PatientFile => {
  const f = buildSampleFileBase(id)
  if (id !== 'p-2') return f
  const at = '2026-08-20T08:40:00Z'
  return {
    ...f,
    visits: [
      ...f.visits,
      {
        id: 'e-8',
        reference: 'V-2026-000097',
        arrivedAt: at,
        status: 'closed',
        type: 'opd',
        triage: 'green',
        triageReason: 'Ear pain for 2 days',
        practitioner: 'Dr. Mukamana Béatrice',
        stations: ['triage', 'consultation', 'pharmacy', 'cashier'],
        currentStation: null,
        diagnosis: 'Acute otitis media',
        complaint: 'Ear pain for 2 days',
        total: 9500,
        balance: 0,
        billStatus: 'posted',
        closedAt: '2026-08-20T10:05:00Z',
      },
    ],
    vitals: [
      ...f.vitals,
      {
        encounterId: 'e-8',
        code: 'temp',
        value: 38.6,
        text: null,
        unit: '°C',
        at,
        by: 'Nyirahabimana Chantal',
      },
      {
        encounterId: 'e-8',
        code: 'weight',
        value: 20.8,
        text: null,
        unit: 'kg',
        at,
        by: 'Nyirahabimana Chantal',
      },
    ],
    conditions: [
      ...f.conditions,
      {
        id: 'c-8',
        encounterId: 'e-8',
        text: 'Acute otitis media',
        icd10: 'H66.9',
        type: 'primary',
        provisional: false,
        at,
        by: 'Dr. Mukamana Béatrice',
      },
    ],
  }
}

/**
 * The sample file as the signed-in sample person may see it (0088): the manager and a head see
 * everything; a doctor or nurse treating today's visit sees the safety summary and today's
 * visit, past visits private; others see the identity only.
 */
const withSamplePrivacy = (f: PatientFile): PatientFile => {
  const access = sampleAccess(f.patient.id, f.visits)
  const views = new Map(f.visits.map((v) => [v.id, sampleVisitView(access, v)]))
  const seen = (encounterId: string) => views.get(encounterId) != null
  const p = f.patient
  const lastVitals = [...new Map(f.vitals.map((v) => [v.code, v])).values()]
  const identity = access.level === 'identity'
  return {
    ...f,
    access,
    safetyHidden: identity,
    patient: identity
      ? { ...p, allergies: null, allergies_none: undefined, blood_group: null, notes: null }
      : p,
    document:
      identity && f.document
        ? {
            ...f.document,
            allergies: null,
            allergiesNone: false,
            bloodGroup: null,
            weightKg: null,
            weightAt: null,
          }
        : f.document,
    visits: f.visits.map((v) => {
      const view = views.get(v.id) ?? null
      return view
        ? { ...v, private: false, view }
        : { ...v, private: true, view: null, diagnosis: null, triageReason: null }
    }),
    vitals: f.vitals.filter((v) => seen(v.encounterId)),
    conditions: f.conditions.filter((c) => seen(c.encounterId)),
    summary: identity
      ? null
      : {
          allergies: p.allergies,
          allergiesNone: !!p.allergies_none,
          bloodGroup: p.blood_group,
          alerts: p.notes,
          flags: p.flags,
          chronic:
            p.id === 'p-3'
              ? [
                  {
                    text: 'Essential hypertension',
                    icd10: 'I10',
                    since: '2025-11-04T09:00:00Z',
                    lastAt: '2026-10-12T14:00:00Z',
                  },
                ]
              : [],
          medications:
            p.id === 'p-3'
              ? [
                  {
                    item: 'Amlodipine 5 mg',
                    dose: '1 tablet',
                    frequency: 'once a day',
                    days: 30,
                    at: '2026-10-12T14:20:00Z',
                    until: '2026-11-11T14:20:00Z',
                    by: 'Dr. Mukamana Béatrice',
                  },
                ]
              : [],
          lastVitals: lastVitals.map((v) => ({
            code: v.code,
            value: v.value,
            unit: v.unit,
            at: v.at,
            by: v.by,
          })),
          lastVisitAt: f.visits[0]?.arrivedAt ?? null,
        },
  }
}

// ---------------------------------------------------------------- register
const PAGE = 50
export function usePatientsList(query: string, page: number) {
  return useQuery({
    queryKey: ['patients', 'list', query, page],
    queryFn: async (): Promise<{ total: number; rows: PatientRow[] }> => {
      if (!supabase) {
        const q = query.trim().toLowerCase()
        const rows = sampleRows.filter(
          (r) =>
            !q ||
            `${r.surname} ${r.givenNames} ${r.fileNumber} ${r.phone ?? ''}`
              .toLowerCase()
              .includes(q),
        )
        return { total: rows.length, rows }
      }
      const { data, error } = await supabase.rpc('patients_list', {
        p_query: query.trim() || null,
        p_limit: PAGE,
        p_offset: page * PAGE,
      })
      if (error) throw apiError(error)
      const d = data as { total: number; rows: PatientRow[] }
      return {
        total: Number(d.total),
        rows: d.rows.map((r) => ({
          ...r,
          visits: Number(r.visits),
          balanceDue: Number(r.balanceDue),
        })),
      }
    },
  })
}
export const PATIENTS_PAGE_SIZE = PAGE

// ---------------------------------------------------------------- file
/** A patient's file as the reader may see it (also read once by a paper: lib/patient-paper.ts). */
export async function fetchPatientFile(id: string): Promise<PatientFile> {
  if (!supabase) return withSamplePrivacy(sampleFile(id))
  const { data, error } = await supabase.rpc('patient_file', { p_patient_id: id })
  if (error) throw apiError(error)
  const f = data as PatientFile
  return {
    ...f,
    visits: f.visits.map((v) => ({
      ...v,
      total: v.total == null ? null : Number(v.total),
      balance: v.balance == null ? null : Number(v.balance),
    })),
    vitals: f.vitals.map((v) => ({ ...v, value: v.value == null ? null : Number(v.value) })),
    bills: f.bills.map((b) => ({
      ...b,
      total: Number(b.total),
      patientShare: Number(b.patientShare),
      insurerShare: Number(b.insurerShare),
      balance: Number(b.balance),
    })),
  }
}

export function usePatientFile(id: string) {
  return useQuery({
    queryKey: ['patients', 'file', id],
    // another desk works on the same visit: keep it fresh while open
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: () => fetchPatientFile(id),
  })
}

export type NoIdReason = 'child' | 'not_issued' | 'foreigner'

/** Records why a patient has no national ID (null clears it); the file stops asking for one. */
export async function setNoNationalId(patientId: string, reason: NoIdReason | null) {
  if (!supabase) return
  const { error } = await supabase.rpc('set_no_national_id', {
    p_patient_id: patientId,
    p_reason: reason,
  })
  if (error) throw apiError(error)
}

/** Sample mode: the plain fields Edit details changes. */
const SAMPLE_TEXT_FIELDS = [
  'surname',
  'given_names',
  'sex',
  'birth_date',
  'id_type',
  'national_id',
  'id_number',
  'no_national_id',
  'phone_1',
  'phone_2',
  'email',
  'province',
  'district',
  'sector',
  'cell',
  'village',
  'occupation',
  'marital_status',
  'ubudehe_category',
  'emergency_name',
  'emergency_phone',
] as const

export function usePatientActions(id: string) {
  const qc = useQueryClient()
  const update = useMutation({
    /**
     * `allergies_none: true` records "no known allergies" (0084): it clears the allergy text;
     * writing an allergy clears it again.
     */
    mutationFn: async (
      fields: Record<string, string | number | boolean | null | Record<string, string>>,
    ) => {
      if (!supabase) {
        const f = sampleFileCache.get(id)
        if (f && fields.extra && typeof fields.extra === 'object') f.patient.extra = fields.extra
        // the identity and contact details as typed (the database cleans and checks them)
        if (f)
          for (const k of SAMPLE_TEXT_FIELDS)
            if (k in fields) {
              const v = fields[k]
              Object.assign(f.patient, { [k]: v === '' || v == null ? null : v })
            }
        if (f) {
          const text = typeof fields.allergies === 'string' ? fields.allergies.trim() : ''
          if (text) Object.assign(f.patient, { allergies: text, allergies_none: false })
          else if ('allergies' in fields || fields.allergies_none === true)
            Object.assign(f.patient, {
              allergies: null,
              allergies_none:
                fields.allergies_none === true ||
                (!('allergies_none' in fields) && !!f.patient.allergies_none),
            })
          else if (fields.allergies_none === false) f.patient.allergies_none = false
          if (f.document)
            Object.assign(f.document, {
              allergies: f.patient.allergies,
              allergiesNone: !!f.patient.allergies_none,
            })
        }
        return
      }
      const { error } = await supabase.rpc('update_patient', { p_patient_id: id, p_fields: fields })
      if (error) throw apiError(error)
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['patients'] }),
  })
  return { update }
}

// ---------------------------------------------------------------- clinical record of a visit
/** A previous version of a diagnosis or a note (0104): what it said, who wrote it, who replaced it and why. */
export interface RecordVersion {
  text: string | null
  icd10?: string | null
  type?: 'primary' | 'secondary' | null
  provisional?: boolean | null
  /** When that version was written, and by whom. */
  since: string | null
  wroteBy: string | null
  replacedAt: string
  replacedBy: string | null
  reason: string | null
}
export interface Diagnosis {
  id: string
  text: string
  icd10: string | null
  type: 'primary' | 'secondary'
  /** Mirrors stage === 'differential' (the readers before 0127). */
  provisional: boolean
  /** 0127: step 3 (a possible diagnosis) or step 5 (confirmed). Absent before: provisional. */
  stage?: DiagnosisStage
  /** 0127: a definitive diagnosis confirmed from the differential list: that differential. */
  differentialId?: string | null
  at: string
  by: string | null
  /** Who wrote it (0104): the author or the manager may change or remove it. */
  byId?: string | null
  /** Last changed (0104), with the reason; the previous versions in `history`. */
  editedAt?: string | null
  editedBy?: string | null
  editReason?: string | null
  /** Removed with a reason (0104): shown struck through, never counted. */
  removedAt?: string | null
  removedBy?: string | null
  removeReason?: string | null
  history?: RecordVersion[]
  /**
   * 0192: a possible diagnosis (step 3) the doctor left unticked when he saved step 5: when, by
   * whom. Absent (null) otherwise, and on a database before 0192.
   */
  notConfirmedAt?: string | null
  notConfirmedBy?: string | null
  notConfirmedById?: string | null
}
/**
 * 0192: what the doctor saves in step 5, in one go: the possible diagnoses ticked (in the order
 * shown: the first is the main diagnosis when none stands), those left unticked ("not
 * confirmed"), and the other diagnoses typed.
 */
export interface DefinitiveSave {
  confirm: string[]
  notConfirmed: string[]
  other: string[]
  /** 0218: the ICD-10 or ICD-11 code of a typed diagnosis, by its words (dxKey). */
  otherCodes?: Record<string, string>
}
/**
 * partial: a database before 0192 saved the ticks and the typed ones, not the "not confirmed"
 * (nothing keeps them: step 5 is saved again after the update). savedSome: a tick or a typed
 * diagnosis was written.
 */
export interface DefinitiveSaved {
  partial: boolean
  savedSome: boolean
}
export type DiagnosisStage = 'differential' | 'definitive'
/** The step of a diagnosis (0127), read from the provisional mark before 0127. */
export const stageOf = (d: Pick<Diagnosis, 'stage' | 'provisional'>): DiagnosisStage =>
  d.stage ?? (d.provisional ? 'differential' : 'definitive')
/** The doctor's texts of a visit (0127, visit_section): steps 1, 2 and 6. */
/** 0216: 'background' — the patient's past and long-standing illnesses, under the history. */
export type SectionKey = 'complaint' | 'hpi' | 'background' | 'exam' | 'plan'
export interface VisitSection {
  id?: string
  text: string
  at: string
  by: string | null
  byId?: string | null
  editedAt?: string | null
  editedBy?: string | null
  editReason?: string | null
  history?: RecordVersion[]
}
export interface ClinicalNote {
  id: string
  text: string
  at: string
  by: string | null
  byId?: string | null
  editedAt?: string | null
  editedBy?: string | null
  editReason?: string | null
  history?: RecordVersion[]
}
/** The lock of a finished visit and the reader's edit window (0104 visit_edit_status). */
export interface VisitEditLock {
  closed: boolean
  closedAt: string | null
  closedBy: string | null
  /** The reader holds an open edit window: until when. */
  active: boolean
  expiresAt: string | null
  grantId: string | null
  reason: string | null
  /** The reader may ask for a code (a clinician who treated the patient, or the manager). */
  canRequest: boolean
  /** A code was e-mailed and not typed yet. */
  pending: { requestedAt: string; codeUntil: string; triesLeft: number; reason?: string } | null
}
export interface Prescription {
  id: string
  /** Who prescribed it (migration 0060). */
  by?: string | null
  item: string
  dose: string | null
  route: string | null
  frequency: string | null
  days: number | null
  quantity: number
  instructions: string | null
  at: string
  dispensed: boolean
  /** Collected at the pharmacy, given in the room by the prescriber (migration 0035), or bought
   *  at an outside pharmacy (0100: never charged, never at the clinic pharmacy). */
  supply?: RxSupply
  /** The clinic's medicine (null: a medicine the clinic does not hold, bought outside; 0100). */
  itemId?: string | null
  /** The official (RHIA) list code of a medicine picked from that list (0100). */
  referenceCode?: string | null
  /** Units the pharmacy already gave (a line partly given cannot go outside; 0100). */
  quantityGiven?: number
  /** Who decided where it is given, when and why (0100). */
  supplySetAt?: string | null
  supplySetBy?: string | null
  supplyReason?: string | null
  /** The remainder of a partly given line sent outside: the original line (0104). */
  splitFrom?: string | null
  givenAt?: string | null
  givenBy?: string | null
  /** The pharmacy could not hand it over, and why (migration 0056). */
  notGivenAt?: string | null
  notGivenReason?: string | null
  /** Who wrote it: the prescriber (or the manager) may cancel it while it waits (0082). */
  prescriberId?: string | null
  /** Still waiting at the pharmacy (not handed over, not given, not cancelled). */
  pending?: boolean
  cancelledAt?: string | null
  cancelReason?: string | null
  cancelledBy?: string | null
  /** Who wrote it, with title and registration, for the printed prescription (0084). */
  prescriber?: DocPerson | null
}

/** A warning when prescribing (never a refusal): the medicine's rule and the prescriber. */
export interface RxWarning {
  kind: 'prescribingRule' | 'hospitalOnly' | 'needsNote' | 'needsApproval'
  rule: string | null
  specialty?: string | null
}

/** Who gives a prescribed medicine: the clinic pharmacy, the prescriber in the room, or an
 *  outside pharmacy where the patient buys it (0100). */
export type RxSupply = 'pharmacy' | 'room' | 'outside'

/** What prescribe answers: for 'room' (given here), whether it was charged and taken from a store. */
export interface PrescribeResult {
  id: string | null
  supply: RxSupply
  charged: boolean
  stockTaken: boolean
  /** The room store it was taken from. */
  locationId: string | null
  warnings: RxWarning[]
}

/** Where a prescription line stands. */
export type PrescriptionState =
  'waiting' | 'given' | 'room' | 'notGiven' | 'returned' | 'cancelled' | 'outside'
export function prescriptionState(p: Prescription): PrescriptionState {
  if (p.cancelledAt) return 'cancelled'
  // bought at an outside pharmacy (also after the pharmacy said "not given")
  if (p.supply === 'outside') return 'outside'
  if (p.notGivenAt) return /^returned:/i.test(p.notGivenReason ?? '') ? 'returned' : 'notGiven'
  if (p.supply === 'room') return 'room'
  if (p.dispensed || p.givenAt) return 'given'
  return 'waiting'
}
export interface TestOrder {
  id: string
  test: string
  category: 'lab' | 'imaging'
  /** The desk that carries it out (migration 0052). */
  station?: string | null
  status: string
  reason: string | null
  at: string
  /** 0141: an ultrasound done by a doctor (themselves or a colleague), not the ultrasound desk. */
  doerId?: string | null
  doer?: string | null
  result: {
    findings: string | null
    impression: string | null
    /** 0141: the region examined (an ultrasound). */
    detail?: { region?: string | null } | null
    verified: boolean
    corrected?: boolean
    correctionReason?: string | null
    at?: string | null
    by?: string | null
    /** Who validated (else entered) it, with title and registration (0084). */
    byPerson?: DocPerson | null
  } | null
}

/** A test result in the patient file (all visits). */
export interface PatientResult {
  id: string
  encounterId: string
  test: string
  category: 'lab' | 'imaging'
  status: string
  reason: string | null
  orderedAt: string
  orderedBy: string | null
  findings: string | null
  impression: string | null
  verified: boolean
  resultAt: string | null
  resultBy: string | null
}

export function usePatientResults(patientId: string) {
  return useQuery({
    queryKey: ['patients', patientId, 'results'],
    // another desk works on the same visit: keep it fresh while open
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<PatientResult[]> => {
      if (!supabase) return []
      const { data, error } = await supabase.rpc('patient_results', { p_patient_id: patientId })
      if (error) throw apiError(error)
      return (data as PatientResult[]) ?? []
    },
  })
}
export interface VisitClinical {
  diagnoses: Diagnosis[]
  notes: ClinicalNote[]
  prescriptions: Prescription[]
  orders: TestOrder[]
  /** With the document details (birth date, phone, insurer, member no., weight…) from 0084. */
  patient:
    | ({
        id: string
        allergies: string | null
        bloodGroup: string | null
        notes: string | null
        flags: Record<string, unknown>
      } & Partial<DocPatient>)
    | null
  /** Reference, date, service and department of the visit (0084; absent before). */
  visit?: DocVisit | null
  /**
   * 0088: the reader may not see this visit's record: the lists come empty (not "nothing
   * recorded"); show "Past records are private" with the Request / Emergency buttons (access).
   */
  private?: boolean
  /** 0088: how the reader sees this visit (null when private). */
  view?: VisitView | null
  /** 0088: present when private: what the reader may ask for. */
  access?: PatientAccess
  /** 0104: the lock of a finished visit and the reader's edit window (absent before 0104). */
  editLock?: VisitEditLock | null
  /**
   * 0126: patient records are for doctors. True for someone who is not a doctor: a private visit
   * says "Patient records are for doctors"; a desk view (view 'desk') carries only the desk's part.
   */
  forDoctors?: boolean
  /** 0126 (view 'desk'): the parts of the visit this person's desks work on. */
  desk?: { pharmacy: boolean; treating: boolean; laboratory: boolean; ultrasound: boolean }
  /** 0126 (view 'desk'): finishing needs to know, without the words. */
  hasPrimaryDiagnosis?: boolean
  hasNoDiagnosis?: boolean
  /** 0127: the doctor's texts (steps 1, 2, 6); a desk view: only what the reader wrote. */
  sections?: Partial<Record<SectionKey, VisitSection>>
  /** 0127: the orders to the nurses (step 6); a desk view: the reader's. */
  nurseOrders?: NurseOrder[]
  /** 0127: finishing needs the chief complaint (a desk view knows without its words). */
  hasComplaint?: boolean
  /** 0141: what the ward added to the bill (acts, medicines) besides the doctor's orders. */
  extras?: VisitExtra[]
}

/** A treatment or medicine put on the bill by someone other than a doctor (0141). */
export interface VisitExtra {
  id: string
  description: string
  quantity: number
  unitPrice: number
  kind: 'act' | 'medicine'
  at: string
  byId: string | null
  by: string | null
  byRole: string | null
  office: string | null
  /** A doctor's order of this visit asked for it. */
  ordered: boolean
}
const EMPTY_CLINICAL: VisitClinical = {
  diagnoses: [],
  notes: [],
  prescriptions: [],
  orders: [],
  patient: null,
}
const sampleClinical = new Map<string, VisitClinical>()
const sampleAgo = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const sampleRxLine = (
  p: Partial<Prescription> & Pick<Prescription, 'id' | 'item' | 'quantity'>,
): Prescription => ({
  by: 'Dr. Mukamana Béatrice',
  dose: '1 tab',
  route: 'oral',
  frequency: 'BD',
  days: 5,
  instructions: null,
  at: sampleAgo(25),
  dispensed: false,
  supply: 'pharmacy',
  givenAt: null,
  givenBy: null,
  prescriberId: 'u-doc',
  pending: true,
  quantityGiven: 0,
  ...p,
})
/** The sample visit's patient (the visit header's Mukamana Alice, insured, 62 kg). */
const sampleClinicalPatient = (): NonNullable<VisitClinical['patient']> => ({
  id: 'p-sample',
  allergies: 'Penicillin (rash)',
  bloodGroup: 'O+',
  notes: null,
  flags: {},
  birthDate: '1995-03-12',
  ageEstimated: false,
  sex: 'female',
  phone: '0788123456',
  allergiesNone: false,
  insurer: 'RSSB (RAMA)',
  insurerType: 'rssb_rama',
  memberNo: '1234567',
  coveragePct: 85,
  weightKg: 62,
  weightAt: new Date().toISOString(),
})
const sampleVisitRefs = new Map<string, string>()
/** The sample visit finished yesterday (0104): the lock, the code and the edit window. */
export const SAMPLE_CLOSED_VISIT = 'e-done'
/** The past sample visit of Habimana Eric (p-2): private until the manager, a head in charge or
 *  an approved request opens it (0088, 0257). */
export const SAMPLE_PAST_VISIT = 'e-8'
const SAMPLE_PAST_PATIENT = 'p-2'
const sampleVisit = (encounterId: string): DocVisit => {
  let ref = sampleVisitRefs.get(encounterId)
  if (!ref) {
    ref = `V-2026-${String(124 + sampleVisitRefs.size).padStart(6, '0')}`
    sampleVisitRefs.set(encounterId, ref)
  }
  const closed = encounterId === SAMPLE_CLOSED_VISIT || encounterId === SAMPLE_PAST_VISIT
  return {
    id: encounterId,
    reference: ref,
    at: new Date(Date.now() - (closed ? 26 * 60 : 45) * 60_000).toISOString(),
    status: closed ? 'closed' : 'open',
    closedAt: closed ? new Date(Date.now() - 25 * 60 * 60_000).toISOString() : null,
    service: 'consultation',
    department: null,
    referredBy: null,
    noDiagnosis: sampleNoDx.get(encounterId) ?? null,
    nextAppointment: sampleNextAppointment.get(encounterId) ?? null,
  }
}
/**
 * Sample edit windows (0104): the code is always 123456; a window lasts 30 minutes. The lock as
 * visit_edit_status answers it, for the sample closed visit only.
 */
const sampleEditWindows = new Map<string, { expiresAt: string; reason: string }>()
const sampleCodesAsked = new Map<string, { codeUntil: string; triesLeft: number; reason: string }>()
export const SAMPLE_EDIT_CODE = '123456'
export const sampleEditLock = (encounterId: string): VisitEditLock | null => {
  const v = sampleVisit(encounterId)
  if (v.status !== 'closed') return null
  const w = sampleEditWindows.get(encounterId)
  const active = !!w && new Date(w.expiresAt).getTime() > Date.now()
  const asked = sampleCodesAsked.get(encounterId)
  return {
    closed: true,
    closedAt: v.closedAt,
    closedBy: 'Dr. Mukamana Béatrice',
    active,
    expiresAt: active ? w.expiresAt : null,
    grantId: active ? `grant-${encounterId}` : null,
    reason: active ? w.reason : null,
    // the code is for the clinicians who treated the visit and the manager, not for a desk that
    // reads it through an approved request (0257)
    canRequest: !['receptionist', 'cashier'].includes(useSession.getState().user?.role ?? ''),
    pending:
      asked && new Date(asked.codeUntil).getTime() > Date.now() && asked.triesLeft > 0
        ? { requestedAt: new Date().toISOString(), ...asked }
        : null,
  }
}
export const sampleRequestEditCode = (encounterId: string, reason: string) => {
  sampleCodesAsked.set(encounterId, {
    codeUntil: new Date(Date.now() + 10 * 60_000).toISOString(),
    triesLeft: 5,
    reason: reason.trim(),
  })
  sampleEditWindows.delete(encounterId)
  return { grantId: `grant-${encounterId}`, masked: 'b•••@example.com' }
}
export const sampleVerifyEditCode = (encounterId: string, code: string) => {
  const asked = sampleCodesAsked.get(encounterId)
  if (!asked || new Date(asked.codeUntil).getTime() < Date.now())
    throw apiError({
      code: 'P0002',
      message: 'no code was asked for this visit, or it has expired: ask for a new one',
    })
  if (asked.triesLeft <= 0)
    throw apiError({ code: '42501', message: 'too many wrong codes: ask for a new one' })
  // as the database answers a wrong code: counted, not refused
  if (code.replace(/\s/g, '') !== SAMPLE_EDIT_CODE) {
    asked.triesLeft -= 1
    return { ok: false as const, triesLeft: asked.triesLeft }
  }
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString()
  sampleEditWindows.set(encounterId, { expiresAt, reason: asked.reason })
  sampleCodesAsked.delete(encounterId)
  return { ok: true as const, expiresAt }
}
/** Sample mode: the clinical record takes changes while open or inside an edit window. */
const sampleMayWrite = (encounterId: string) => {
  const lock = sampleEditLock(encounterId)
  if (lock && !lock.active)
    throw apiError({ code: 'P0002', message: 'visit not found or already closed' })
}
/** Sample prescription numbers: the last one per visit and the year's counter. */
const sampleRx = new Map<string, PrescriptionNumber>()
let sampleRxSeq = 122
// The sample visit e-1 (the doctor's patient): one medicine waiting at the pharmacy, one bought
// at an outside pharmacy (none at the clinic) and one the pharmacy could not give (out of stock).
// 0127: the six steps filled — the complaint and its history, the examination, three possible
// diagnoses (one confirmed by the malaria test), two tests with their results, the plan; the
// orders to the nurses come from nurse-orders.ts.
const sampleDoc = { by: 'Dr. Mukamana Béatrice', byId: 'u-doc' }
/**
 * 0192, sample mode: the possible diagnoses the doctor saved unticked in step 5 ("not
 * confirmed"), by id. On e-1: malaria confirmed (ticked), typhoid not confirmed (the Widal test
 * was not significant), viral fever not decided.
 */
const sampleNotConfirmed = new Map<string, { at: string; by: string | null; byId: string | null }>([
  ['d-s0b', { at: sampleAgo(29), ...sampleDoc }],
])
sampleClinical.set('e-1', {
  ...EMPTY_CLINICAL,
  sections: {
    complaint: {
      text: 'Fever, headache and chills for 3 days',
      at: sampleAgo(40),
      ...sampleDoc,
    },
    hpi: {
      text: 'Fever since Sunday, worse at night, with chills and a frontal headache. Vomited twice yesterday. No cough, no diarrhoea. Took paracetamol at home with little effect. Lives near the lake; no bed net.',
      at: sampleAgo(39),
      ...sampleDoc,
    },
    exam: {
      text: [
        'General: tired, conscious, not pale, no jaundice. T 38.9 °C, pulse 104.',
        'Chest: clear. Heart: no murmur.',
        'Abdomen: soft, spleen just palpable, no tenderness.',
        'Neuro: no neck stiffness.',
      ].join('\n'),
      at: sampleAgo(36),
      ...sampleDoc,
    },
    plan: {
      text: 'Treat uncomplicated malaria (artemether-lumefantrine 3 days). First dose of paracetamol here; fluids. Come back at once if vomiting or confusion. Review in 3 days with a new test if the fever goes on.',
      at: sampleAgo(22),
      ...sampleDoc,
    },
  },
  diagnoses: [
    {
      id: 'd-s0',
      text: 'Uncomplicated malaria',
      icd10: 'B50.9',
      type: 'secondary',
      provisional: true,
      stage: 'differential',
      at: sampleAgo(35),
      ...sampleDoc,
    },
    {
      id: 'd-s0b',
      text: 'Typhoid fever',
      icd10: 'A01.0',
      type: 'secondary',
      provisional: true,
      stage: 'differential',
      at: sampleAgo(35),
      ...sampleDoc,
    },
    {
      id: 'd-s0c',
      text: 'Viral fever',
      icd10: 'B34.9',
      type: 'secondary',
      provisional: true,
      stage: 'differential',
      at: sampleAgo(34),
      ...sampleDoc,
    },
    {
      id: 'd-s1',
      text: 'Uncomplicated malaria',
      icd10: 'B50.9',
      type: 'primary',
      provisional: false,
      stage: 'definitive',
      differentialId: 'd-s0',
      at: sampleAgo(30),
      ...sampleDoc,
    },
  ],
  notes: [],
  orders: [
    {
      id: 'o-s1',
      test: 'Malaria rapid test (RDT)',
      category: 'lab',
      station: 'laboratory',
      status: 'verified',
      reason: 'Fever 3 days, lives near the lake',
      at: sampleAgo(34),
      result: {
        findings: 'P. falciparum antigen: positive',
        impression: 'Malaria RDT positive',
        verified: true,
        at: sampleAgo(31),
        by: 'Uwera Diane',
      },
    },
    {
      id: 'o-s2',
      test: 'Widal test',
      category: 'lab',
      station: 'laboratory',
      status: 'verified',
      reason: 'Fever, headache: typhoid?',
      at: sampleAgo(34),
      result: {
        findings: 'O 1/40, H 1/40',
        impression: 'Not significant',
        verified: true,
        at: sampleAgo(30),
        by: 'Uwera Diane',
      },
    },
  ],
  patient: sampleClinicalPatient(),
  visit: sampleVisit('e-1'),
  prescriptions: [
    sampleRxLine({
      id: 'rx-s1',
      itemId: 'it-3',
      item: 'Artemether-lumefantrine 20/120 mg',
      quantity: 24,
      dose: '4 tab',
      days: 3,
    }),
    sampleRxLine({
      id: 'rx-s2',
      itemId: 'it-4',
      item: 'Ciprofloxacin 500 mg',
      quantity: 10,
      instructions: 'after meals',
      supply: 'outside',
      pending: false,
      supplySetAt: sampleAgo(25),
      supplySetBy: 'Dr. Mukamana Béatrice',
    }),
    sampleRxLine({
      id: 'rx-s3',
      itemId: 'it-5',
      item: 'Ibuprofen 400 mg',
      quantity: 15,
      frequency: 'TDS',
      pending: false,
      notGivenAt: sampleAgo(8),
      notGivenReason: 'Out of stock',
    }),
  ],
})

// The sample visit finished yesterday (0104): a diagnosis edited once, a note, one medicine
// bought outside, a laboratory test with its result. Opened read-only until a code is typed.
sampleClinical.set(SAMPLE_CLOSED_VISIT, {
  ...EMPTY_CLINICAL,
  sections: {
    complaint: { text: 'Sore throat for 3 days', at: sampleAgo(26 * 60), ...sampleDoc },
    exam: {
      text: 'T 38.4 °C. Tonsils swollen with white exudate, tender neck glands. Chest clear.',
      at: sampleAgo(26 * 60),
      ...sampleDoc,
    },
    plan: {
      text: 'Amoxicillin 10 days, bought outside. Salt-water gargles.',
      at: sampleAgo(25 * 60 + 30),
      ...sampleDoc,
    },
  },
  diagnoses: [
    {
      id: 'd-done1',
      text: 'Acute tonsillitis',
      icd10: 'J03.9',
      type: 'primary',
      provisional: false,
      at: sampleAgo(26 * 60),
      by: 'Dr. Mukamana Béatrice',
      byId: 'u-doc',
      editedAt: sampleAgo(25 * 60 + 40),
      editedBy: 'Dr. Mukamana Béatrice',
      editReason: 'throat swab came back: bacterial, not viral',
      history: [
        {
          text: 'Acute pharyngitis',
          icd10: 'J02.9',
          type: 'primary',
          provisional: true,
          since: sampleAgo(26 * 60),
          wroteBy: 'Dr. Mukamana Béatrice',
          replacedAt: sampleAgo(25 * 60 + 40),
          replacedBy: 'Dr. Mukamana Béatrice',
          reason: 'throat swab came back: bacterial, not viral',
        },
      ],
    },
  ],
  notes: [
    {
      id: 'n-done1',
      text: 'Sore throat for 3 days, fever 38.4 °C, tonsils swollen with exudate. No cough.',
      at: sampleAgo(26 * 60),
      by: 'Dr. Mukamana Béatrice',
      byId: 'u-doc',
    },
  ],
  orders: [
    {
      id: 'o-done1',
      test: 'Throat swab',
      category: 'lab',
      station: 'laboratory',
      status: 'verified',
      reason: 'exudate on the tonsils',
      at: sampleAgo(26 * 60 - 10),
      result: {
        findings: 'Group A streptococcus',
        impression: 'Bacterial tonsillitis',
        verified: true,
        at: sampleAgo(25 * 60 + 50),
        by: 'Niyonzima Aimable',
      },
    },
  ],
  patient: sampleClinicalPatient(),
  visit: sampleVisit(SAMPLE_CLOSED_VISIT),
  prescriptions: [
    sampleRxLine({
      id: 'rx-done1',
      itemId: 'it-1',
      item: 'Amoxicillin 500 mg',
      quantity: 30,
      frequency: 'TDS',
      days: 10,
      at: sampleAgo(25 * 60 + 30),
      supply: 'outside',
      pending: false,
      supplySetAt: sampleAgo(25 * 60 + 30),
      supplySetBy: 'Dr. Mukamana Béatrice',
    }),
  ],
})

// the past visit of Habimana Eric (0257: read by whoever holds an approved request)
sampleClinical.set(SAMPLE_PAST_VISIT, {
  ...EMPTY_CLINICAL,
  sections: {
    complaint: { text: 'Ear pain for 2 days', at: sampleAgo(26 * 60), ...sampleDoc },
    exam: {
      text: 'T 38.6 °C. Right eardrum red and bulging. Throat and chest clear.',
      at: sampleAgo(26 * 60),
      ...sampleDoc,
    },
    plan: {
      text: 'Amoxicillin for 7 days, paracetamol for the fever. Back in 3 days if no better.',
      at: sampleAgo(25 * 60 + 30),
      ...sampleDoc,
    },
  },
  diagnoses: [
    {
      id: 'd-past1',
      text: 'Acute otitis media',
      icd10: 'H66.9',
      type: 'primary',
      provisional: false,
      at: sampleAgo(26 * 60),
      by: 'Dr. Mukamana Béatrice',
      byId: 'u-doc',
    },
  ],
  notes: [
    {
      id: 'n-past1',
      text: 'Ear pain for 2 days, fever 38.6 °C, no discharge. Eating and drinking well.',
      at: sampleAgo(26 * 60),
      by: 'Dr. Mukamana Béatrice',
      byId: 'u-doc',
    },
  ],
  patient: {
    ...sampleClinicalPatient(),
    id: SAMPLE_PAST_PATIENT,
    allergies: null,
    birthDate: '2018-07-01',
    sex: 'male',
    phone: '0722987654',
    weightKg: 20.8,
  },
  visit: sampleVisit(SAMPLE_PAST_VISIT),
  prescriptions: [
    sampleRxLine({
      id: 'rx-past1',
      itemId: 'it-1',
      item: 'Amoxicillin 250 mg',
      quantity: 21,
      frequency: 'TDS',
      days: 7,
      at: sampleAgo(25 * 60 + 30),
      supply: 'outside',
      pending: false,
      supplySetAt: sampleAgo(25 * 60 + 30),
      supplySetBy: 'Dr. Mukamana Béatrice',
    }),
  ],
})

/**
 * 0126, sample mode: what visit_clinical gives someone who is not a doctor. A finished visit is
 * private ("for doctors"); an open one is the desk's part: what they wrote, the pharmacy's
 * medicines, a treating desk's medicines given in the room, the laboratory's / ultrasound's tests,
 * the safety fields. The live database does the same (visit_clinical_desk).
 */
const sampleForDesk = (c: VisitClinical, encounterId: string): VisitClinical => {
  const user = useSession.getState().user
  if (!user || isDoctorUser(user)) return c
  const role = user.dbRole ?? user.role
  const closed = c.visit?.status === 'closed' || encounterId === SAMPLE_CLOSED_VISIT
  // 0257: an approved request opens the past visit whole, as to a doctor
  if (closed && c.patient?.id && sampleGranted(c.patient.id)) return { ...c, view: 'request' }
  // a manager who is not a doctor runs the clinic: no desk part (as visit_desk_working)
  if (closed || role === 'receptionist' || role === 'cashier' || role === 'manager')
    return {
      ...EMPTY_CLINICAL,
      patient: c.patient,
      visit: c.visit,
      private: true,
      view: null,
      forDoctors: true,
    }
  const pharmacy = role === 'pharmacist'
  const treating = role === 'nurse'
  const laboratory = role === 'lab_tech'
  const ultrasound = role === 'sonographer'
  const runs = (o: TestOrder) =>
    (laboratory &&
      (o.station ?? (o.category === 'imaging' ? 'ultrasound' : 'laboratory')) === 'laboratory') ||
    (ultrasound &&
      (o.station ?? (o.category === 'imaging' ? 'ultrasound' : 'laboratory')) === 'ultrasound')
  return {
    ...c,
    diagnoses: c.diagnoses.filter((d) => d.byId === user.id),
    notes: c.notes.filter((n) => n.byId === user.id),
    // 0127: the doctor's texts are records: only what the reader wrote; the orders for them
    sections: Object.fromEntries(
      Object.entries(c.sections ?? {}).filter(([, s]) => s?.byId === user.id),
    ),
    nurseOrders: sampleVisitNurseOrders(encounterId, true),
    hasComplaint: !!c.sections?.complaint,
    prescriptions: c.prescriptions.filter(
      (p) => p.prescriberId === user.id || pharmacy || (treating && p.supply === 'room'),
    ),
    orders: c.orders.filter(runs),
    visit: c.visit ? { ...c.visit, noDiagnosis: null } : c.visit,
    private: false,
    view: 'desk',
    forDoctors: true,
    desk: { pharmacy, treating, laboratory, ultrasound },
    hasPrimaryDiagnosis: c.diagnoses.some((d) => d.type === 'primary' && !d.removedAt),
    hasNoDiagnosis: !!c.visit?.noDiagnosis,
  }
}

/** A visit's clinical record as the reader may see it (the query of `useVisitClinical`; also
 *  read once by the Prescriptions page to show or print a prescription again, 0254). */
export async function fetchVisitClinical(encounterId: string): Promise<VisitClinical> {
  if (!supabase) {
    const c = sampleClinical.get(encounterId) ?? {
      ...EMPTY_CLINICAL,
      patient: sampleClinicalPatient(),
      visit: sampleVisit(encounterId),
    }
    return sampleForDesk(
      {
        ...c,
        // 0192: a possible diagnosis saved unticked in step 5: by whom, when
        diagnoses: c.diagnoses.map((d) => {
          const n = stageOf(d) === 'differential' ? sampleNotConfirmed.get(d.id) : undefined
          return n
            ? { ...d, notConfirmedAt: n.at, notConfirmedBy: n.by, notConfirmedById: n.byId }
            : d
        }),
        // the reason no diagnosis was found and the follow-up booked, as they are now
        visit: {
          ...(c.visit ?? sampleVisit(encounterId)),
          noDiagnosis: sampleNoDx.get(encounterId) ?? null,
          nextAppointment: sampleNextAppointment.get(encounterId) ?? null,
        },
        editLock: sampleEditLock(encounterId),
        // 0127: the orders to the nurses, as they are now
        nurseOrders: sampleVisitNurseOrders(encounterId),
        hasComplaint: !!c.sections?.complaint,
      },
      encounterId,
    )
  }
  const { data, error } = await supabase.rpc('visit_clinical', { p_encounter_id: encounterId })
  if (error) throw apiError(error)
  const d = (data ?? EMPTY_CLINICAL) as VisitClinical
  return {
    ...d,
    prescriptions: d.prescriptions.map((p) => ({ ...p, quantity: Number(p.quantity) })),
  }
}

export function useVisitClinical(encounterId: string) {
  return useQuery({
    queryKey: ['visit', encounterId, 'clinical'],
    // another desk works on the same visit: keep it fresh while open
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    queryFn: () => fetchVisitClinical(encounterId),
  })
}

export interface Item {
  id: string
  code: string
  name: string
  strength: string | null
  form: string | null
  unit: string | null
  cashPrice: number | null
  /** The word one piece is sold by, when it differs from the unit (0198 reads it). */
  sellingUnit?: string | null
  /**
   * 0198: what one piece holds and its parts (lib/dose.ts reads them: pieceContentOf,
   * partModeOf); undefined on a database without 0198.
   */
  dose?: ItemDose | null
}
export function useItems() {
  return useQuery({
    queryKey: ['catalogue', 'items'],
    queryFn: async (): Promise<Item[]> => {
      if (!supabase)
        return [
          {
            id: 'it-1',
            code: 'AMOX500',
            name: 'Amoxicillin',
            strength: '500 mg',
            form: 'capsule',
            unit: 'cap',
            cashPrice: 300,
          },
          {
            id: 'it-2',
            code: 'PARA500',
            name: 'Paracetamol',
            strength: '500 mg',
            form: 'tablet',
            unit: 'tab',
            cashPrice: 50,
          },
          {
            id: 'it-3',
            code: 'AL20120',
            name: 'Artemether-lumefantrine',
            strength: '20/120 mg',
            form: 'tablet',
            unit: 'tab',
            cashPrice: 500,
          },
          // none at the sample pharmacy: "Not in the clinic's stock"
          {
            id: 'it-4',
            code: 'CIPRO500',
            name: 'Ciprofloxacin',
            strength: '500 mg',
            form: 'tablet',
            unit: 'tab',
            cashPrice: 150,
          },
          {
            id: 'it-5',
            code: 'IBU400',
            name: 'Ibuprofen',
            strength: '400 mg',
            form: 'tablet',
            unit: 'tab',
            cashPrice: 40,
          },
          // 0198: a syrup given by the ml (a bottle of 100 ml)
          {
            id: 'it-6',
            code: 'SYR100',
            name: 'Cough syrup',
            strength: '100 ml',
            form: 'syrup',
            unit: 'bottle',
            cashPrice: 1500,
          },
        ].map((i): Item => ({ ...i, dose: sampleDoseOf(i.id) }))
      const { data, error } = await supabase
        .from('items_catalogue')
        .select('*')
        .eq('active', true)
        .order('name_generic')
      if (error) throw apiError(error)
      return (
        data as {
          id: string
          code: string
          name_generic: string
          strength: string | null
          form: string | null
          unit: string | null
          selling_unit?: string | null
          cash_price: number | string | null
        }[]
      ).map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name_generic,
        strength: r.strength,
        form: r.form,
        unit: r.unit,
        cashPrice: r.cash_price == null ? null : Number(r.cash_price),
        sellingUnit: r.selling_unit ?? null,
        // 0198 (absent on an older database)
        dose: itemDoseFromRow(r as unknown as Record<string, unknown>) ?? undefined,
      }))
    },
  })
}

/**
 * The usable (unexpired) units of each medicine at the clinic pharmacy (0100 rx_stock), for the
 * prescription form: { itemId: units }; a medicine missing has none. Null before 0100 (the form
 * then says nothing about stock).
 */
export function useRxStock(enabled = true) {
  return useQuery({
    queryKey: ['stock', 'rx-stock'],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<string, number> | null> => {
      if (!supabase) {
        const main = sampleStock.locations.find((l) => l.type === 'pharmacy')?.id ?? 'l-pharm'
        return Object.fromEntries(
          sampleStock.items.map((x) => [x.id, Math.max(0, sampleStock.usable(x.id, main))]),
        )
      }
      const { data, error } = await supabase.rpc('rx_stock')
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      const items = (data as { items?: Record<string, number | string> } | null)?.items ?? {}
      return Object.fromEntries(Object.entries(items).map(([k, v]) => [k, Number(v)]))
    },
  })
}

export function useClinicalActions(encounterId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['visit', encounterId] })
    void qc.invalidateQueries({ queryKey: ['queue'] })
    void qc.invalidateQueries({ queryKey: ['patients'] })
    void qc.invalidateQueries({ queryKey: ['access', encounterId] })
    void qc.invalidateQueries({ queryKey: ['routing', encounterId] })
  }
  const local = () => {
    const c = sampleClinical.get(encounterId) ?? {
      ...EMPTY_CLINICAL,
      diagnoses: [],
      notes: [],
      prescriptions: [],
      orders: [],
      patient: sampleClinicalPatient(),
      visit: sampleVisit(encounterId),
    }
    sampleClinical.set(encounterId, c)
    return c
  }
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase!.rpc(fn, args)
    if (error) throw apiError(error)
    return data
  }
  const now = () => new Date().toISOString()

  const sampleUser = () => useSession.getState().user
  /** 0130: the visit's next definitive diagnosis is primary when none stands yet (as the database). */
  const sampleNextType = (): 'primary' | 'secondary' =>
    local().diagnoses.some(
      (x) => !x.removedAt && x.type === 'primary' && stageOf(x) === 'definitive',
    )
      ? 'secondary'
      : 'primary'
  /** 0130: the primary removed (or made a possible one): the oldest definitive one takes it. */
  const sampleSettlePrimary = () => {
    const left = local().diagnoses.filter((x) => !x.removedAt && stageOf(x) === 'definitive')
    if (left.length && !left.some((x) => x.type === 'primary')) {
      ;[...left].sort((a, b) => a.at.localeCompare(b.at))[0]!.type = 'primary'
      // a primary diagnosis written: "no diagnosis found" no longer stands (as the database)
      sampleNoDx.delete(encounterId)
    }
  }
  const addDiagnosis = useMutation({
    mutationFn: async (i: {
      text: string
      icd10?: string
      /** 0130: none sent: the first definitive diagnosis of the visit is the primary one. */
      type?: 'primary' | 'secondary'
      provisional: boolean
      /** 0127: step 3 or step 5 (default: from provisional). */
      stage?: DiagnosisStage
      /** 0127: a definitive diagnosis also written in the differential list, for the record. */
      alsoDifferential?: boolean
    }) => {
      const stage: DiagnosisStage = i.stage ?? (i.provisional ? 'differential' : 'definitive')
      if (!supabase) {
        sampleMayWrite(encounterId)
        const base = {
          text: i.text,
          icd10: i.icd10?.trim().toUpperCase() || null,
          at: now(),
          by: sampleUser()?.name ?? null,
          byId: sampleUser()?.id ?? null,
        }
        let dd: string | null = null
        if (stage === 'definitive' && i.alsoDifferential) {
          dd = `d-${Date.now()}-dd`
          local().diagnoses.push({
            ...base,
            id: dd,
            type: 'secondary',
            provisional: true,
            stage: 'differential',
          })
        }
        const differential = stage === 'differential'
        const type = differential ? 'secondary' : (i.type ?? sampleNextType())
        local().diagnoses.push({
          ...base,
          id: `d-${Date.now()}`,
          type,
          provisional: differential,
          stage,
          differentialId: dd,
        })
        // a primary diagnosis written: "no diagnosis found" no longer stands (0125)
        if (type === 'primary') sampleNoDx.delete(encounterId)
        return
      }
      const res = await supabase.rpc('add_visit_diagnosis', {
        p_encounter_id: encounterId,
        p_text: i.text,
        p_icd10: i.icd10 || null,
        p_type: i.type ?? null,
        p_stage: stage,
        p_also_differential: !!i.alsoDifferential,
      })
      if (!res.error) return
      // a database before 0127: the provisional mark
      if (!isMissingFunction(res.error)) throw apiError(res.error)
      await call('add_diagnosis', {
        p_encounter_id: encounterId,
        p_text: i.text,
        p_icd10: i.icd10 || null,
        p_type: i.type ?? 'primary',
        p_provisional: stage === 'differential',
      })
    },
    onSuccess: refresh,
  })
  /**
   * 0192: step 5 in one save, all or nothing (save_definitive_diagnoses): the possible
   * diagnoses ticked get their definitive diagnosis, linked; those left unticked are "not
   * confirmed" under the doctor's name; the typed ones are new definitive diagnoses.
   */
  const saveDefinitive = useMutation({
    mutationFn: async (input: DefinitiveSave): Promise<DefinitiveSaved> => {
      const i = cleanDefinitiveSave(input)
      const savedSome = i.confirm.length + i.other.length > 0
      if (!supabase) {
        const user = sampleUser()
        // 0126: the record is the doctor's
        if (!isDoctorUser(user))
          throw apiError({
            code: '42501',
            message: 'not allowed: patient records are for doctors',
            hint: 'not_doctor',
          })
        sampleMayWrite(encounterId)
        const c = local()
        const possible = (id: string) =>
          c.diagnoses.find((x) => x.id === id && !x.removedAt && stageOf(x) === 'differential')
        // every check before anything is written, as the database
        if (i.confirm.some((id) => i.notConfirmed.includes(id)))
          throw apiError({
            code: '22023',
            message: 'a possible diagnosis is confirmed or not confirmed, not both',
          })
        const sent = [...i.confirm, ...i.notConfirmed]
        if (sent.some((id) => !possible(id)))
          throw apiError({ code: 'P0002', message: 'diagnosis not found' })
        if (sent.some((id) => c.diagnoses.some((x) => x.differentialId === id && !x.removedAt)))
          throw apiError({
            code: '22023',
            message: 'this diagnosis is already confirmed',
            hint: 'already_confirmed',
          })
        // typed words of a possible diagnosis: tick it instead; of a confirmed one: confirmed already
        const listed = c.diagnoses.filter((x) => !x.removedAt && stageOf(x) === 'differential')
        const isConfirmed = (id: string) =>
          c.diagnoses.some((x) => x.differentialId === id && !x.removedAt)
        const matching = listed.filter((x) => i.other.some((t) => dxKey(t) === dxKey(x.text)))
        if (matching.some((x) => !isConfirmed(x.id)))
          throw apiError({
            code: '22023',
            message: 'this diagnosis is in the list of possible diagnoses: tick it instead',
          })
        if (matching.length)
          throw apiError({
            code: '22023',
            message: 'this diagnosis is already confirmed',
            hint: 'already_confirmed',
          })
        if (i.other.some((t) => t.length < 2))
          throw apiError({ code: '22023', message: 'the diagnosis needs a description' })
        const by = { by: user?.name ?? null, byId: user?.id ?? null }
        for (const id of i.notConfirmed)
          if (!sampleNotConfirmed.has(id)) sampleNotConfirmed.set(id, { at: now(), ...by })
        const stamp = Date.now()
        let n = 0
        const add = (text: string, icd10: string | null, differentialId: string | null) =>
          c.diagnoses.push({
            id: `d-${stamp}-${n++}`,
            text,
            icd10,
            // 0130: the first definitive diagnosis of the visit is the primary one
            type: sampleNextType(),
            provisional: false,
            stage: 'definitive',
            differentialId,
            at: now(),
            ...by,
          })
        for (const id of i.confirm) {
          const d = possible(id)!
          add(d.text, d.icd10, d.id)
          // ticked now: a "not confirmed" of before is taken back
          sampleNotConfirmed.delete(id)
        }
        for (const text of i.other)
          add(text, i.otherCodes?.[dxKey(text)]?.trim().toUpperCase() || null, null)
        if (c.diagnoses.some((x) => !x.removedAt && x.type === 'primary'))
          sampleNoDx.delete(encounterId)
        return { partial: false, savedSome }
      }
      const args = {
        p_encounter_id: encounterId,
        p_confirm: i.confirm,
        p_not_confirmed: i.notConfirmed,
        p_other: i.other,
      }
      // 0218: the codes of the typed diagnoses go with them (a database before 0218 does not
      // take them: the diagnoses are then saved in words, as before)
      const coded = Object.keys(i.otherCodes ?? {}).length > 0
      let res = await supabase.rpc(
        'save_definitive_diagnoses',
        coded ? { ...args, p_other_codes: i.otherCodes } : args,
      )
      if (coded && res.error && isMissingFunction(res.error))
        res = await supabase.rpc('save_definitive_diagnoses', args)
      if (!res.error) return { partial: false, savedSome }
      if (!isMissingFunction(res.error)) throw apiError(res.error)
      // a database before 0192: one call per tick, then the typed ones (not all or nothing; the
      // refresh shows what was saved). "Not confirmed" is not kept anywhere: the screen says to
      // save step 5 again once the database is updated
      for (const id of i.confirm) await call('confirm_differential', { p_id: id, p_type: null })
      for (const text of i.other)
        await call('add_visit_diagnosis', {
          p_encounter_id: encounterId,
          p_text: text,
          p_icd10: null,
          p_type: null,
          p_stage: 'definitive',
          p_also_differential: false,
        })
      return { partial: i.notConfirmed.length > 0, savedSome }
    },
    onSettled: refresh,
  })
  /** 0127: the doctor's text of a step (complaint, history, examination, plan); '' clears it. */
  const saveSection = useMutation({
    mutationFn: async (i: { section: SectionKey; text: string; reason?: string | null }) => {
      const text = i.text.trim()
      if (!supabase) {
        sampleMayWrite(encounterId)
        const c = local()
        const sections = (c.sections ??= {})
        const old = sections[i.section]
        if (!text) {
          delete sections[i.section]
          return
        }
        if (old?.text === text) return
        sections[i.section] = old
          ? {
              ...old,
              text,
              editedAt: now(),
              editedBy: sampleUser()?.name ?? null,
              editReason: i.reason?.trim() || null,
              history: [
                sampleVersion(
                  { text: old.text },
                  old.editedAt ?? old.at,
                  old.editedBy ?? old.by,
                  i.reason?.trim() ?? '',
                ),
                ...(old.history ?? []),
              ],
            }
          : { text, at: now(), by: sampleUser()?.name ?? null, byId: sampleUser()?.id ?? null }
        return
      }
      await call('save_visit_section', {
        p_encounter_id: encounterId,
        p_section: i.section,
        p_text: text,
        p_reason: i.reason?.trim() || null,
      })
    },
    onSuccess: refresh,
  })
  const addNote = useMutation({
    mutationFn: async (text: string) => {
      if (!supabase) {
        sampleMayWrite(encounterId)
        local().notes.push({
          id: `n-${Date.now()}`,
          text,
          at: now(),
          by: sampleUser()?.name ?? null,
          byId: sampleUser()?.id ?? null,
        })
        return
      }
      await call('add_clinical_note', { p_encounter_id: encounterId, p_text: text })
    },
    onSuccess: refresh,
  })
  /** A previous version, as the sample keeps it when a line is changed. */
  const sampleVersion = (
    from: { text: string; icd10?: string | null; type?: Diagnosis['type']; provisional?: boolean },
    since: string,
    wroteBy: string | null,
    reason: string,
  ): RecordVersion => ({
    text: from.text,
    icd10: from.icd10 ?? null,
    type: from.type ?? null,
    provisional: from.provisional ?? null,
    since,
    wroteBy,
    replacedAt: now(),
    replacedBy: sampleUser()?.name ?? null,
    reason,
  })
  /**
   * The author of a diagnosis (or the manager) changes it with a reason (0104 update_condition):
   * the previous version stays in the history. While the visit is open or in an edit window.
   */
  const updateDiagnosis = useMutation({
    mutationFn: async (i: {
      id: string
      text: string
      /** 0130: not asked any more: undefined keeps the code (and the type) as they are. */
      icd10?: string
      type?: 'primary' | 'secondary'
      provisional: boolean
      reason: string
    }) => {
      if (!supabase) {
        sampleMayWrite(encounterId)
        const d = local().diagnoses.find((x) => x.id === i.id)
        if (!d) throw apiError({ code: 'P0002', message: 'diagnosis not found' })
        if (i.reason.trim().length < 3)
          throw apiError({ code: '22023', message: 'say why the diagnosis is changed' })
        d.history = [
          sampleVersion(d, d.editedAt ?? d.at, d.editedBy ?? d.by, i.reason.trim()),
          ...(d.history ?? []),
        ]
        Object.assign(d, {
          text: i.text.trim(),
          icd10: i.icd10 == null ? d.icd10 : i.icd10.trim().toUpperCase() || null,
          type: i.provisional ? 'secondary' : (i.type ?? d.type),
          provisional: i.provisional,
          // the step follows the mark, as update_condition does (a possible one links nothing)
          stage: i.provisional ? 'differential' : 'definitive',
          ...(i.provisional ? { differentialId: null } : {}),
          editedAt: now(),
          editedBy: sampleUser()?.name ?? null,
          editReason: i.reason.trim(),
        })
        // 0192: made definitive by this edit: a "not confirmed" of before is taken back (as the
        // database), so set back to possible later it reads "Not decided"
        if (!i.provisional) sampleNotConfirmed.delete(i.id)
        sampleSettlePrimary()
        return
      }
      await call('update_condition', {
        p_id: i.id,
        p_text: i.text.trim(),
        // an empty code clears it, null keeps the old one (0130: the screen sends none)
        p_icd10: i.icd10 == null ? null : i.icd10.trim().toUpperCase(),
        p_type: i.type ?? null,
        p_provisional: i.provisional,
        p_reason: i.reason.trim(),
      })
    },
    onSuccess: refresh,
  })
  /** The author (or the manager) removes a diagnosis with a reason (0104 remove_condition). */
  const removeDiagnosis = useMutation({
    mutationFn: async (i: { id: string; reason: string }) => {
      if (!supabase) {
        sampleMayWrite(encounterId)
        const d = local().diagnoses.find((x) => x.id === i.id)
        if (!d) throw apiError({ code: 'P0002', message: 'diagnosis not found' })
        if (i.reason.trim().length < 3)
          throw apiError({ code: '22023', message: 'say why the diagnosis is removed' })
        Object.assign(d, {
          removedAt: now(),
          removedBy: sampleUser()?.name ?? null,
          removeReason: i.reason.trim(),
        })
        sampleSettlePrimary()
        return
      }
      await call('remove_condition', { p_id: i.id, p_reason: i.reason.trim() })
    },
    onSuccess: refresh,
  })
  /** The author of a note (or the manager) changes its text with a reason (0104 update_note). */
  const updateNote = useMutation({
    mutationFn: async (i: { id: string; text: string; reason: string }) => {
      if (!supabase) {
        sampleMayWrite(encounterId)
        const n = local().notes.find((x) => x.id === i.id)
        if (!n) throw apiError({ code: 'P0002', message: 'note not found' })
        if (i.reason.trim().length < 3)
          throw apiError({ code: '22023', message: 'say why the note is changed' })
        n.history = [
          sampleVersion({ text: n.text }, n.editedAt ?? n.at, n.editedBy ?? n.by, i.reason.trim()),
          ...(n.history ?? []),
        ]
        Object.assign(n, {
          text: i.text.trim(),
          editedAt: now(),
          editedBy: sampleUser()?.name ?? null,
          editReason: i.reason.trim(),
        })
        return
      }
      await call('update_note', { p_id: i.id, p_text: i.text.trim(), p_reason: i.reason.trim() })
    },
    onSuccess: refresh,
  })
  /**
   * One medicine. 'pharmacy': it waits at the pharmacy, the patient collects it (and pays at the
   * end of the visit). 'room' (given here): taken now from a room store the prescriber holds
   * (`locationId`, else their own), never expired, charged to the visit's bill; refused when the
   * store has not enough (MS003: offer "for the pharmacy"), when the prescriber holds no store
   * (42501 no_room_store) or a store they do not hold (42501 not_holder). Never refused for the
   * prescribing rule: `warnings` say it. 'outside' (0100): the patient buys it at an outside
   * pharmacy: never charged, never at the clinic pharmacy, no stock moved; `item` may be null
   * then, for a medicine the clinic does not hold (`medicineName`, and `referenceCode` when
   * picked from the official list).
   */
  const prescribe = useMutation({
    mutationFn: async (i: {
      item: Item | null
      /** Outside, not a clinic medicine: its name (and the official list code). */
      medicineName?: string
      referenceCode?: string | null
      quantity: number
      dose?: string
      route?: string
      frequency?: string
      days?: number
      instructions?: string
      supply?: RxSupply
      station?: string
      /** Given here: the room store to take it from (default: the prescriber's own). */
      locationId?: string | null
    }): Promise<PrescribeResult> => {
      const supply = i.supply ?? 'pharmacy'
      const name = i.item
        ? `${i.item.name} ${i.item.strength ?? ''}`.trim()
        : (i.medicineName ?? '').trim()
      if (!supabase) {
        let loc: string | null = null
        if (!i.item && supply !== 'outside')
          throw new Error('this medicine is not sold at the clinic')
        const roomItem = supply === 'room' ? i.item : null
        if (roomItem) {
          const q = Math.ceil(i.quantity)
          const mine = sampleStock.locations.filter(
            (l) =>
              l.active !== false &&
              isRoomStore(l) &&
              (sampleIsManager() || sampleStock.holds(l.id)) &&
              (!i.locationId || l.id === i.locationId),
          )
          if (!mine.length) throw sampleRefusal(i.locationId ? 'notHolder' : 'noRoomStore', '42501')
          loc = mine.find((l) => sampleStock.usable(roomItem.id, l.id) >= q)?.id ?? null
          if (!loc) throw sampleRefusal('roomShort', 'MS003')
          sampleStock.move(roomItem.id, loc, null, q)
        }
        const id = `rx-${Date.now()}-${local().prescriptions.length}`
        local().prescriptions.push({
          supply,
          givenAt: supply === 'room' ? now() : null,
          givenBy: null,
          id,
          item: name,
          itemId: i.item?.id ?? null,
          referenceCode: i.referenceCode ?? null,
          quantityGiven: 0,
          supplySetAt: now(),
          supplySetBy: 'Dr. Mukamana Béatrice',
          dose: i.dose ?? null,
          route: i.route ?? null,
          frequency: i.frequency ?? null,
          days: i.days ?? null,
          quantity: i.quantity,
          instructions: i.instructions ?? null,
          at: now(),
          dispensed: supply === 'room',
          prescriberId: 'u-doc',
          pending: supply === 'pharmacy',
        })
        return {
          id,
          supply,
          charged: supply === 'room' && i.item?.cashPrice != null,
          stockTaken: supply === 'room',
          locationId: loc,
          warnings: [],
        }
      }
      const args: Record<string, unknown> = {
        p_supply: supply,
        p_station: i.station ?? null,
        p_encounter_id: encounterId,
        p_item_id: i.item?.id ?? null,
        p_quantity: i.quantity,
        p_dose: i.dose || null,
        p_route: i.route || null,
        p_frequency: i.frequency || null,
        p_duration_days: i.days ?? null,
        p_instructions: i.instructions || null,
      }
      // only when chosen, so a database before 0082 (ten arguments) still takes it
      if (i.locationId) args.p_location_id = i.locationId
      // bought outside (0100): the name kept on the line, and the official list code
      if (supply === 'outside') {
        args.p_medicine_name = name || null
        args.p_reference_code = i.referenceCode ?? null
      }
      let res = await supabase.rpc('prescribe', args)
      if (res.error && i.locationId && isMissingFunction(res.error)) {
        delete args.p_location_id
        res = await supabase.rpc('prescribe', args)
      }
      if (res.error) throw apiError(res.error)
      const r = (res.data ?? null) as Partial<PrescribeResult> | null
      return {
        id: r?.id ?? null,
        supply: r?.supply === 'room' || r?.supply === 'outside' ? r.supply : supply,
        charged: r?.charged ?? true,
        stockTaken: r?.stockTaken ?? supply === 'room',
        locationId: r?.locationId ?? null,
        warnings: Array.isArray(r?.warnings) ? r.warnings : [],
      }
    },
    onSuccess: () => {
      refresh()
      // given here: the room store's figures follow
      void qc.invalidateQueries({ queryKey: ['stock'] })
    },
  })
  /**
   * The prescriber changes who gives a line not given yet (0100 rx_set_supply): 'outside' (the
   * patient buys it at an outside pharmacy: it leaves the pharmacy's list, the pharmacy is told)
   * or back to 'pharmacy' (a clinic medicine, open visit). The pharmacist may not.
   */
  const setSupply = useMutation({
    mutationFn: async (i: {
      requestId: string
      supply: 'pharmacy' | 'outside'
      reason?: string
    }): Promise<{ id: string; supply: 'pharmacy' | 'outside'; pending: number }> => {
      if (!supabase) {
        const p = local().prescriptions.find((x) => x.id === i.requestId)
        if (p) {
          if (i.supply === 'pharmacy' && !p.itemId)
            throw new Error(
              'this medicine is not sold at the clinic: it can only be bought outside',
            )
          Object.assign(p, {
            supply: i.supply,
            pending: i.supply === 'pharmacy',
            supplySetAt: now(),
            supplySetBy: 'Dr. Mukamana Béatrice',
            supplyReason: i.reason?.trim() || null,
            ...(i.supply === 'pharmacy' ? { notGivenAt: null, notGivenReason: null } : {}),
          })
        }
        return {
          id: i.requestId,
          supply: i.supply,
          pending: local().prescriptions.filter((x) => x.pending).length,
        }
      }
      const d = (await call('rx_set_supply', {
        p_request_id: i.requestId,
        p_supply: i.supply,
        p_reason: i.reason?.trim() || null,
      })) as { id?: string; supply?: string; pending?: number | string } | null
      return {
        id: d?.id ?? i.requestId,
        supply: d?.supply === 'pharmacy' ? 'pharmacy' : 'outside',
        pending: Number(d?.pending ?? 0),
      }
    },
    onSuccess: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: ['stock'] })
      void qc.invalidateQueries({ queryKey: ['my-prescriptions'] })
    },
  })
  /**
   * The prescriber (or the manager) cancels a line still waiting at the pharmacy, with a reason
   * of at least 3 characters; the pharmacy is told. `pending`: lines still waiting on the visit.
   */
  const cancelPrescription = useMutation({
    mutationFn: async (i: {
      requestId: string
      reason: string
    }): Promise<{ id: string; pending: number; balance: number | null }> => {
      if (!supabase) {
        const p = local().prescriptions.find((x) => x.id === i.requestId)
        if (p)
          Object.assign(p, {
            cancelledAt: now(),
            cancelReason: i.reason.trim(),
            cancelledBy: null,
            pending: false,
          })
        return {
          id: i.requestId,
          pending: local().prescriptions.filter((x) => x.pending).length,
          balance: null,
        }
      }
      const d = (await call('cancel_prescription', {
        p_request_id: i.requestId,
        p_reason: i.reason.trim(),
      })) as { id: string; pending: number | string; balance: number | string | null } | null
      return {
        id: d?.id ?? i.requestId,
        pending: Number(d?.pending ?? 0),
        balance: d?.balance == null ? null : Number(d.balance),
      }
    },
    onSuccess: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: ['stock'] })
      void qc.invalidateQueries({ queryKey: ['my-prescriptions'] })
    },
  })
  /**
   * A medicine given here by mistake is put back (0083 undo_given_here): the person who gave it
   * (the same day) or the manager, with a reason. The units go back into the room store; an open
   * bill loses the line, a posted bill gets a credit note (mode 'credit').
   */
  const undoGivenHere = useMutation({
    mutationFn: async (i: {
      requestId: string
      reason: string
    }): Promise<{
      units: number
      mode: 'bill' | 'credit'
      credit: number
      balance: number | null
    }> => {
      if (!supabase) {
        const p = local().prescriptions.find((x) => x.id === i.requestId)
        if (p)
          Object.assign(p, {
            givenAt: null,
            givenBy: null,
            notGivenAt: now(),
            notGivenReason: `returned: ${i.reason.trim()}`,
          })
        return { units: p ? Math.ceil(p.quantity) : 0, mode: 'bill', credit: 0, balance: null }
      }
      const d = (await call('undo_given_here', {
        p_request_id: i.requestId,
        p_reason: i.reason.trim(),
      })) as {
        units?: number | string
        mode?: string
        credit?: number | string
        balance?: number | string | null
      } | null
      return {
        units: Number(d?.units ?? 0),
        mode: d?.mode === 'credit' ? 'credit' : 'bill',
        credit: Number(d?.credit ?? 0),
        balance: d?.balance == null ? null : Number(d.balance),
      }
    },
    onSuccess: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: ['stock'] })
      void qc.invalidateQueries({ queryKey: ['my-prescriptions'] })
    },
  })
  /** One or several tests; with `from`, the patient goes to the test desk now and comes back to
   *  that desk (and this clinician) once the last result is written. */
  const orderTests = useMutation({
    mutationFn: async (i: {
      tests: { serviceId: string; name: string; group: string }[]
      reason?: string
      from?: string | null
      /** Urgent: to the top of the lab's list (migration 0060). */
      urgent?: boolean
      /** 0141: an ultrasound done by this doctor (themselves or a colleague): no queue at the desk. */
      doer?: string | null
    }) => {
      if (!supabase) {
        i.tests.forEach((x, k) =>
          local().orders.push({
            id: `o-${Date.now()}-${k}`,
            test: x.name,
            category: x.group === 'imaging' ? 'imaging' : 'lab',
            status: 'ordered',
            reason: i.reason ?? null,
            at: now(),
            result: null,
          }),
        )
        return
      }
      const { error } = await supabase.rpc('order_tests', {
        p_encounter_id: encounterId,
        p_service_ids: i.tests.map((x) => x.serviceId),
        p_reason: i.reason || null,
        p_from: i.from ?? null,
        // only when urgent, so a database without migration 0060 still takes the order
        ...(i.urgent ? { p_priority: 2 } : {}),
        // 0141: the full function has no defaults: every parameter goes with the doer
        ...(i.doer ? { p_priority: i.urgent ? 2 : 3, p_doer: i.doer } : {}),
      })
      if (!error) return
      // Database without migration 0044 yet: order one by one (the patient is not sent back).
      if (!/order_tests/.test(error.message)) throw apiError(error)
      for (const x of i.tests)
        await call('order_test', {
          p_encounter_id: encounterId,
          p_service_id: x.serviceId,
          p_reason: i.reason || null,
          p_priority: 3,
        })
    },
    onSuccess: refresh,
  })
  /** Finish; with `noDiagnosis` when no diagnosis was found (0125: the reason is kept). */
  const finishVisit = useMutation({
    mutationFn: async (i?: { noDiagnosis?: NoDiagnosisKind | null; note?: string | null }) => {
      const kind = i?.noDiagnosis ?? null
      const note = i?.note?.trim() || null
      if (!supabase) {
        // 0127: the chief complaint (step 1) is written before finishing
        if (!local().sections?.complaint)
          throw apiError({
            code: '23514',
            message: 'write the chief complaint (step 1) before finishing the visit',
            hint: 'complaint_needed',
          })
        if (kind) {
          if (kind === 'other' && (note?.length ?? 0) < 3)
            throw apiError({ code: '22023', message: 'say why no diagnosis was found' })
          sampleNoDx.set(encounterId, {
            kind,
            note,
            at: now(),
            by: sampleUser()?.name ?? null,
          })
        }
        return
      }
      // the extra arguments only when needed: a database before 0125 still finishes as before
      await call(
        'finish_visit',
        kind
          ? { p_encounter_id: encounterId, p_no_diagnosis: kind, p_no_diagnosis_note: note }
          : { p_encounter_id: encounterId },
      )
    },
    onSuccess: refresh,
  })
  /** The lab or ultrasound records the result of a test (the ordering doctor is told). */
  const recordResult = useMutation({
    mutationFn: async (i: {
      requestId: string
      findings: string
      impression: string
      verify: boolean
      /** The reason, when a verified result is corrected. */
      correction?: string | null
      /** 0141: the region examined (an ultrasound). */
      detail?: { region?: string | null } | null
    }) => {
      if (!supabase) {
        const o = local().orders.find((x) => x.id === i.requestId)
        if (o)
          Object.assign(o, {
            status: i.verify ? 'verified' : 'resulted',
            result: {
              findings: i.findings || null,
              impression: i.impression || null,
              verified: i.verify,
              at: now(),
              by: null,
            },
          })
        return
      }
      if (i.correction != null) {
        await call('correct_result', {
          p_request_id: i.requestId,
          p_findings: i.findings || null,
          p_impression: i.impression || null,
          p_reason: i.correction,
        })
        return
      }
      await call('record_result', {
        p_request_id: i.requestId,
        p_findings: i.findings || null,
        p_impression: i.impression || null,
        p_verify: i.verify,
        ...(i.detail ? { p_detail: i.detail } : {}),
      })
    },
    onSuccess: refresh,
  })
  /**
   * The printed prescription's number (0084): the visit's last RX-YYYY-NNNNNN while no line was
   * added since, else a new one; with the prescriber's title and registration. Null on a database
   * before 0084 (the caller prints its own reference). Refused (22023, hint no_lines) when nothing
   * is prescribed.
   */
  const prescriptionNumber = useMutation({
    mutationFn: async (): Promise<PrescriptionNumber | null> => {
      if (!supabase) {
        const lines = local()
          .prescriptions.filter((p) => !p.cancelledAt)
          .map((p) => p.id)
        if (!lines.length) throw new Error('nothing is prescribed for this visit')
        const last = sampleRx.get(encounterId)
        if (last && lines.every((x) => last.lineIds.includes(x))) return { ...last, isNew: false }
        const issued: PrescriptionNumber = {
          number: `RX-${new Date().getFullYear()}-${String(++sampleRxSeq).padStart(6, '0')}`,
          issuedAt: now(),
          issuedBy: null,
          lineIds: lines,
          isNew: true,
          prescriber: {
            id: 'u-doc',
            name: 'Dr. Mukamana Béatrice',
            role: 'doctor',
            specialty: 'General practitioner',
            registrationNo: '2017/0458',
            registrationBody: 'RMDC',
          },
        }
        sampleRx.set(encounterId, issued)
        return issued
      }
      const { data, error } = await supabase.rpc('prescription_number', {
        p_encounter_id: encounterId,
      })
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      const d = data as PrescriptionNumber
      return { ...d, lineIds: d.lineIds ?? [], prescriber: d.prescriber ?? null }
    },
  })
  return {
    addDiagnosis,
    saveDefinitive,
    saveSection,
    addNote,
    updateDiagnosis,
    removeDiagnosis,
    updateNote,
    prescribe,
    prescriptionNumber,
    setSupply,
    cancelPrescription,
    undoGivenHere,
    orderTests,
    finishVisit,
    recordResult,
  }
}

// ---------------------------------------------------------------- custom fields of the file
let sampleFields: PatientFieldDef[] = [
  { key: 'next_of_kin', label: 'Next of kin', type: 'text' },
  { key: 'church', label: 'Church / community', type: 'text', required: true },
  {
    key: 'chronic',
    label: 'Chronic condition',
    type: 'choice',
    options: ['None', 'Diabetes', 'Hypertension', 'HIV', 'Asthma', 'Epilepsy'],
  },
]
const FIELDS_KEY = ['settings', 'patient.fields'] as const

/** The fields the manager added to every patient file. */
export function usePatientFields() {
  return useQuery({
    queryKey: FIELDS_KEY,
    staleTime: 60_000,
    queryFn: async (): Promise<PatientFieldDef[]> => {
      if (!supabase) return sampleFields
      const { data, error } = await supabase.rpc('patient_fields')
      if (error) throw apiError(error)
      return Array.isArray(data) ? (data as PatientFieldDef[]) : []
    },
  })
}

/** A file that may already be the person being registered (find_patient_duplicates). */
export interface DuplicateHit {
  id: string
  fileNumber: string
  name: string
}

/**
 * Possible duplicates while a new file is typed: same ID, same phone, or same names and birth
 * date. Asked once the names and a phone or an ID are in; it never blocks registering.
 */
export function useFindDuplicates(p: {
  surname: string
  givenNames: string
  phone: string
  nationalId: string
  birthDate: string
}) {
  const surname = p.surname.trim()
  const givenNames = p.givenNames.trim()
  const phone = p.phone.trim()
  const nationalId = p.nationalId.trim()
  const birthDate = p.birthDate.trim()
  return useQuery({
    queryKey: ['patients', 'duplicates', surname, givenNames, phone, nationalId, birthDate],
    enabled: surname.length >= 2 && givenNames.length >= 2 && (!!phone || !!nationalId),
    staleTime: 60_000,
    queryFn: async (): Promise<DuplicateHit[]> => {
      if (!supabase) return []
      const { data, error } = await supabase.rpc('find_patient_duplicates', {
        p_national_id: nationalId || null,
        p_phone: phone || null,
        p_surname: surname,
        p_given_names: givenNames,
        p_birth_date: birthDate || null,
      })
      if (error) throw apiError(error)
      const rows = (data ?? []) as {
        id: string
        file_number: string
        surname: string
        given_names: string
      }[]
      return rows.map((r) => ({
        id: r.id,
        fileNumber: r.file_number,
        name: `${r.surname} ${r.given_names}`,
      }))
    },
  })
}

/** Manager only: replace the list of custom fields. */
export function useSavePatientFields() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (fields: PatientFieldDef[]) => {
      if (!supabase) {
        sampleFields = fields
        return
      }
      const { error } = await supabase.rpc('save_setting', {
        p_key: 'patient.fields',
        p_value: fields,
      })
      if (error) throw apiError(error)
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: FIELDS_KEY }),
  })
}

// ---------------------------------------------------------------- built-in fields (0108)
let sampleBuiltins: Partial<BuiltinStates> = { national_id: 'required', phone_1: 'required' }
const BUILTINS_KEY = ['settings', 'patient.builtins'] as const

/**
 * Which built-in fields the registration form and Edit details show, hide or require (setting
 * `patient.builtins`); the defaults keep the file as it was on a database before 0108.
 */
export function usePatientBuiltins() {
  return useQuery({
    queryKey: BUILTINS_KEY,
    staleTime: 60_000,
    queryFn: async (): Promise<BuiltinStates> => {
      if (!supabase) return withDefaults(sampleBuiltins)
      const { data, error } = await supabase.rpc('patient_builtins')
      if (error) {
        if (isMissingFunction(error)) return withDefaults({})
        throw apiError(error)
      }
      return withDefaults(data)
    },
  })
}

/** Manager: shown, hidden or required per built-in field. */
export function useSavePatientBuiltins() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (states: BuiltinStates) => {
      if (!supabase) {
        sampleBuiltins = { ...states }
        return
      }
      const { error } = await supabase.rpc('save_patient_builtins', { p_value: states })
      if (error) throw apiError(error)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: BUILTINS_KEY })
      // what the files still need follows the settings
      void qc.invalidateQueries({ queryKey: ['files-to-complete'] })
      void qc.invalidateQueries({ queryKey: ['appointments'] })
    },
  })
}

/** "31 F", "8 M", "4m" for babies. */
export const ageSexOf = (birth: string | null, sex: Sex): string => {
  const letter = { female: 'F', male: 'M', other: '', unknown: '' }[sex]
  if (!birth) return letter || '—'
  const b = new Date(birth)
  const n = new Date()
  let y = n.getFullYear() - b.getFullYear()
  if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) y -= 1
  const age =
    y >= 2
      ? String(y)
      : `${Math.max(0, (n.getFullYear() - b.getFullYear()) * 12 + n.getMonth() - b.getMonth())}m`
  return `${age} ${letter}`.trim()
}
