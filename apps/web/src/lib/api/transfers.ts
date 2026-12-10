import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'
import type { DocPatient, DocPerson } from './patients'
import { transferFormsKnown, transferMoreKnown, transferServiceKnown } from './permissions'
import { cleanExtra, type TransferExtra, type TransferForm } from '@/lib/transfer-forms'

/**
 * 0255 · Transfer of a patient to another facility (Frank, 2026-12-08: "being able to print a
 * document to give, sign and write the transfer, so that it is an official operation, and we
 * record it in our system and mark the patient as left and his bill followed up or finished").
 * One transfer per visit, numbered TRF-YYYY-NNNNNN. Live: transfer_patient, update_transfer,
 * visit_transfer, transfers_list (migration 20270319).
 *
 * 0258 · The note carries what the Ministry of Health's External Transfer Form asks (Facility
 * transfer forms, 2020): the kind of transfer, the times, the caregiver, the staff contacted, a
 * disability; and the receiving facility's answer ("Referral feedback" and "Counter-referral")
 * typed in when the paper comes back: record_transfer_feedback (migration 20270322).
 */
export const TRANSFER_URGENCIES = ['emergency', 'urgent', 'routine', 'follow_up'] as const
export type TransferUrgency = (typeof TRANSFER_URGENCIES)[number]
/** The kinds the Ministry's form knows, offered on a new note ("urgent" stays on older notes). */
export const TRANSFER_KINDS = ['emergency', 'routine', 'follow_up'] as const
export const TRANSFER_CONDITIONS = ['stable', 'watch', 'critical'] as const
export type TransferCondition = (typeof TRANSFER_CONDITIONS)[number]
export const TRANSFER_TRANSPORTS = ['ambulance', 'own', 'other'] as const
export type TransferTransport = (typeof TRANSFER_TRANSPORTS)[number]
/**
 * 0271 · The services of the clinic a transfer note may name as the one that refers: the
 * services the clinic offers, by their key (their words: categories.<key>). A note may also hold
 * words written by hand, and an older note the department of who wrote it.
 */
export const REFERRING_SERVICES = [
  'consultation',
  'dental',
  'physio',
  'nursing',
  'surgery',
  'circ',
  'fp',
  'hiv',
  'laboratory',
  'ultrasound',
] as const
type Say = (key: string, vars?: Record<string, unknown>) => string
/** The service that refers as people read it: the service's name, else the words kept. */
export const referringServiceName = (t: Say, v: string | null | undefined): string | null => {
  const s = (v ?? '').trim()
  if (!s) return null
  return (REFERRING_SERVICES as readonly string[]).includes(s) ? t(`categories.${s}`) : s
}
/** 'pay': the patient pays at the cashier before leaving; 'owe': leaves now, the bill followed up. */
export type TransferBill = 'pay' | 'owe'
/** How the patient left the receiving facility, as its answer says (the form's five circles). */
export const FEEDBACK_OUTCOMES = [
  'cured',
  'follow_up',
  'referred_higher',
  'escaped',
  'died',
] as const
export type FeedbackOutcome = (typeof FEEDBACK_OUTCOMES)[number]

/** What the form holds (every text optional but the facility and the reason). */
export interface TransferDetails {
  facility: string
  department: string
  urgency: TransferUrgency
  reason: string
  diagnosis: string
  findings: string
  vitals: string
  tests: string
  treatment: string
  condition: TransferCondition | ''
  transport: TransferTransport | ''
  escort: string
  contact: string
  /** 0258 · the Ministry's form. Times as "HH:MM". */
  contactPhone: string
  calledAt: string
  ambulanceAt: string
  departedAt: string
  caregiver: string
  caregiverPhone: string
  disability: string
  /**
   * 0271 · the service of the clinic that refers: a service's key (consultation, dental…) or the
   * words written; and which transport, when the patient goes by "Other".
   */
  fromUnit: string
  transportNote: string
  /** 0261 · which of the Ministry's forms the note is written on, and that form's own parts. */
  form: TransferForm
  extra: TransferExtra
}

/** 0260 · A facility of the list to pick from (the Ministry's hospitals and the names used before). */
export interface HealthFacility {
  name: string
  /** The type the Ministry gives ("District Hospital"); null: a name the clinic wrote. */
  kind: string | null
  province: string | null
  district: string | null
  /** How many transfers and referrals of the clinic name it. */
  used: number
}

/** The receiving facility's answer, as typed in from the paper (dates yyyy-mm-dd). */
export interface FeedbackDetails {
  seenOn: string
  dischargedOn: string
  diagnosis: string
  treatment: string
  outcome: FeedbackOutcome | ''
  recommendations: string
  referBackTo: string
  contact: string
  provider: string
  qualification: string
}

export interface TransferFeedback {
  seenOn: string | null
  dischargedOn: string | null
  diagnosis: string | null
  treatment: string | null
  outcome: FeedbackOutcome | null
  recommendations: string | null
  referBackTo: string | null
  contact: string | null
  provider: string | null
  qualification: string | null
  recordedAt: string
  recordedBy: string | null
}

export interface TransferAddress {
  district: string | null
  sector: string | null
  cell: string | null
  village: string | null
}

export interface Transfer {
  id: string
  number: string
  encounterId: string
  patientId: string
  patient: string
  fileNumber: string
  visitReference: string | null
  at: string
  /** When the patient arrived at the clinic for this visit (the form's "admission"). */
  arrivedAt?: string | null
  facility: string
  department: string | null
  urgency: TransferUrgency
  transport: TransferTransport | null
  /** 0271 · which transport, when it is "Other". */
  transportNote?: string | null
  escort: string | null
  contact: string | null
  contactPhone?: string | null
  calledAt?: string | null
  ambulanceAt?: string | null
  departedAt?: string | null
  /**
   * The service of the clinic that refers: since 0271 the one chosen on the note (a service's key
   * or words); before, the department of who wrote it.
   */
  fromUnit?: string | null
  /** 0261 · the form the note is written on (absent before: the general form). */
  form?: TransferForm
  /** 0261 · the special form's own parts (for who reads the record). */
  extra?: TransferExtra | null
  bill: TransferBill
  /** What was owed when the transfer was written (RWF). */
  due: number
  by: DocPerson | null
  byPhone?: string | null
  correctedAt: string | null
  correctedBy: string | null
  /** The receiving facility's answer has been typed in. */
  answered?: boolean
  /** False: the reader learns where the patient went, not what was found (no clinical words). */
  full: boolean
  reason?: string | null
  diagnosis?: string | null
  findings?: string | null
  vitals?: string | null
  tests?: string | null
  treatment?: string | null
  condition?: TransferCondition | null
  disability?: string | null
  /** As typed on the note, else the next of kin of the patient's file. */
  caregiver?: string | null
  caregiverPhone?: string | null
  address?: TransferAddress | null
  feedback?: TransferFeedback | null
  patientDoc?: Partial<DocPatient> | null
  /** The register only: may the reader open (and print) this note? */
  canRead?: boolean
  /** The register only: the outcome the receiving facility wrote, for who reads the record. */
  outcome?: FeedbackOutcome | null
}

const toTransfer = (v: unknown): Transfer | null => {
  if (!v || typeof v !== 'object') return null
  const d = v as Transfer
  return { ...d, due: Number(d.due ?? 0), full: d.full === true, answered: d.answered === true }
}

// ---------------------------------------------------------------- sample mode (no Supabase)
const sampleTransfers = new Map<string, Transfer>()
let sampleSeq = 0
const SAMPLE_WRITER: DocPerson = {
  id: 'u-doc',
  name: 'Dr. Mukamana Béatrice',
  role: 'doctor',
  specialty: 'General practitioner',
  registrationNo: '2017/0458',
  registrationBody: 'RMDC',
}
/** What the form holds as a note keeps it: words trimmed, what is empty as null. */
export const fromDetails = (d: TransferDetails) => ({
  facility: d.facility.trim(),
  department: d.department.trim() || null,
  urgency: d.urgency,
  reason: d.reason.trim(),
  diagnosis: d.diagnosis.trim() || null,
  findings: d.findings.trim() || null,
  vitals: d.vitals.trim() || null,
  tests: d.tests.trim() || null,
  treatment: d.treatment.trim() || null,
  condition: d.condition || null,
  transport: d.transport || null,
  transportNote: d.transport === 'other' ? d.transportNote.trim() || null : null,
  fromUnit: d.fromUnit.trim() || null,
  escort: d.escort.trim() || null,
  contact: d.contact.trim() || null,
  contactPhone: d.contactPhone.trim() || null,
  calledAt: d.calledAt.trim() || null,
  // the time the ambulance was called is said for a patient who goes by ambulance
  ambulanceAt: d.transport === 'ambulance' ? d.ambulanceAt.trim() || null : null,
  departedAt: d.departedAt.trim() || null,
  caregiver: d.caregiver.trim() || null,
  caregiverPhone: d.caregiverPhone.trim() || null,
  disability: d.disability.trim() || null,
  form: d.form,
  extra: cleanExtra(d.form, d.extra),
})
const NEW_IN_0258 = [
  'contactPhone',
  'calledAt',
  'ambulanceAt',
  'departedAt',
  'caregiver',
  'caregiverPhone',
  'disability',
] as const
/** What the database is sent: a database before 0258 gets the parts it knows. */
const toJson = (d: TransferDetails) => {
  const all: Record<string, unknown> = fromDetails(d)
  // a database before 0271 keeps the writer's department and knows no "which transport"
  if (!transferServiceKnown()) {
    delete all.fromUnit
    delete all.transportNote
  }
  if (transferMoreKnown()) return all
  const old: Record<string, unknown> = { ...all }
  // a database before 0261 knows one form
  delete old.form
  delete old.extra
  if (transferFormsKnown()) return old
  for (const key of NEW_IN_0258) delete old[key]
  return { ...old, urgency: d.urgency === 'follow_up' ? 'routine' : d.urgency }
}
const feedbackJson = (f: FeedbackDetails) => ({
  seenOn: f.seenOn || null,
  dischargedOn: f.dischargedOn || null,
  diagnosis: f.diagnosis.trim() || null,
  treatment: f.treatment.trim() || null,
  outcome: f.outcome || null,
  recommendations: f.recommendations.trim() || null,
  referBackTo: f.referBackTo.trim() || null,
  contact: f.contact.trim() || null,
  provider: f.provider.trim() || null,
  qualification: f.qualification.trim() || null,
})

/** Sample mode: two earlier transfers, so the register is not empty the first time it opens. */
const sampleAt = (daysAgo: number, hour: number) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(hour, 20, 0, 0)
  return d.toISOString()
}
const sampleDay = (daysAgo: number) => sampleAt(daysAgo, 9).slice(0, 10)
let sampleSeeded = false
function seedSample() {
  if (sampleSeeded) return
  sampleSeeded = true
  const year = new Date().getFullYear()
  const base = {
    visitReference: null,
    by: SAMPLE_WRITER,
    byPhone: '0788 300 114',
    fromUnit: 'consultation',
    correctedAt: null,
    correctedBy: null,
    full: true,
    patientDoc: null,
    contactPhone: null,
    calledAt: null,
    ambulanceAt: null,
    departedAt: null,
    disability: null,
    caregiver: null,
    caregiverPhone: null,
    address: null,
    feedback: null,
    answered: false,
  }
  const rows: Transfer[] = [
    {
      ...base,
      id: 'trf-s1',
      number: `TRF-${year}-000001`,
      encounterId: 'sample-trf-1',
      patientId: 'p-131',
      patient: 'Habimana Eric',
      fileNumber: 'MMC-000131',
      at: sampleAt(1, 10),
      arrivedAt: sampleAt(1, 8),
      facility: 'Rwamagana Provincial Hospital',
      department: 'Surgery',
      urgency: 'emergency',
      transport: 'ambulance',
      escort: 'Nurse Uwase Claudine',
      contact: 'Dr. Nshimiyimana, surgeon on call',
      contactPhone: '0788 410 220',
      calledAt: '10:05',
      ambulanceAt: '10:08',
      departedAt: '10:40',
      caregiver: 'Mukandori Vestine (wife)',
      caregiverPhone: '0788 512 009',
      address: {
        district: 'Gatsibo',
        sector: 'Kiramuruzi',
        cell: 'Akabuga',
        village: 'Gakoni',
      },
      bill: 'owe',
      due: 12500,
      reason: 'Acute abdomen, suspected appendicitis: needs surgery the clinic does not do.',
      diagnosis: 'Suspected acute appendicitis',
      findings: 'Pain and guarding in the right iliac fossa for 12 hours, fever 38.6 °C.',
      vitals: 'Temperature: 38.6 °C · Pulse: 108 /min · Blood pressure: 118/76 mmHg',
      tests: 'White cells 16.2 × 10⁹/L; malaria test negative.',
      treatment: 'IV line, normal saline 500 mL, paracetamol 1 g IV. Nil by mouth.',
      condition: 'watch',
    },
    {
      ...base,
      id: 'trf-s2',
      number: `TRF-${year}-000002`,
      encounterId: 'sample-trf-2',
      patientId: 'p-118',
      patient: 'Mukamana Josiane',
      fileNumber: 'MMC-000118',
      at: sampleAt(4, 15),
      arrivedAt: sampleAt(4, 14),
      facility: 'King Faisal Hospital',
      department: 'Cardiology',
      urgency: 'routine',
      transport: 'own',
      escort: null,
      contact: null,
      bill: 'pay',
      due: 0,
      reason: 'Heart murmur to assess with an echocardiography.',
      diagnosis: 'Systolic murmur, cause to find',
      findings: null,
      vitals: null,
      tests: null,
      treatment: null,
      condition: 'stable',
      answered: true,
      feedback: {
        seenOn: sampleDay(3),
        dischargedOn: sampleDay(3),
        diagnosis: 'Mild mitral regurgitation',
        treatment: 'Echocardiography done; no medicine needed now.',
        outcome: 'follow_up',
        recommendations:
          'Echocardiography again in 12 months; blood pressure checked every 3 months.',
        referBackTo: 'Muhazi Medical Clinic',
        contact: 'Dr. Mukamana Béatrice',
        provider: 'Dr. Rugamba Jean',
        qualification: 'Cardiologist',
        recordedAt: sampleAt(2, 11),
        recordedBy: SAMPLE_WRITER.name,
      },
    },
  ]
  for (const r of rows) sampleTransfers.set(r.encounterId, r)
  sampleSeq = rows.length
}

const KEY = (encounterId: string) => ['visit', encounterId, 'transfer'] as const

/** The transfer of a visit (null: none, or a database before 0255). */
export function useVisitTransfer(encounterId: string, enabled = true) {
  return useQuery({
    queryKey: KEY(encounterId),
    enabled: enabled && !!encounterId,
    queryFn: async (): Promise<Transfer | null> => {
      if (!supabase) return sampleTransfers.get(encounterId) ?? null
      const { data, error } = await supabase.rpc('visit_transfer', { p_encounter_id: encounterId })
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return toTransfer(data)
    },
  })
}

/** Sample mode: some of the Ministry's hospitals, and the names the sample transfers use. */
const SAMPLE_FACILITIES: readonly [string, string, string, string][] = [
  ['Kiziguro District Hospital', 'District Hospital', 'Eastern Province', 'Gatsibo'],
  ['Ngarama District Hospital', 'District Hospital', 'Eastern Province', 'Gatsibo'],
  ['Gahini District Hospital', 'District Hospital', 'Eastern Province', 'Kayonza'],
  [
    'Rwamagana Level Two Teaching Hospital',
    'Level Two Teaching Hospital',
    'Eastern Province',
    'Rwamagana',
  ],
  ['Nyagatare District Hospital', 'District Hospital', 'Eastern Province', 'Nyagatare'],
  ['King Faisal Hospital', 'Teaching Hospital', 'Kigali City', 'Gasabo'],
  [
    'Kibagabaga Level Two Teaching Hospital',
    'Level Two Teaching Hospital',
    'Kigali City',
    'Gasabo',
  ],
  [
    'Kigali University Teaching Hospital (CHUK)',
    'University Teaching Hospital',
    'Kigali City',
    'Nyarugenge',
  ],
  ['Muhima District Hospital', 'District Hospital', 'Kigali City', 'Nyarugenge'],
]
/** Sample mode: names written on a referral received (lib/api/incoming-referrals tells them). */
const sampleOtherNames: string[] = []
export const sampleFacilityUsed = (name: string) => {
  if (name.trim()) sampleOtherNames.push(name.trim())
}
function sampleFacilities(): HealthFacility[] {
  seedSample()
  const used = new Map<string, { name: string; n: number }>()
  for (const name of [
    ...[...sampleTransfers.values()].map((t) => t.facility),
    ...sampleOtherNames,
  ]) {
    const k = name.trim().toLowerCase()
    used.set(k, { name: used.get(k)?.name ?? name.trim(), n: (used.get(k)?.n ?? 0) + 1 })
  }
  const listed = SAMPLE_FACILITIES.map(([name, kind, province, district]) => ({
    name,
    kind,
    province,
    district,
    used: used.get(name.toLowerCase())?.n ?? 0,
  }))
  const typed = [...used.entries()]
    .filter(([k]) => !SAMPLE_FACILITIES.some(([name]) => name.toLowerCase() === k))
    .map(([, u]) => ({ name: u.name, kind: null, province: null, district: null, used: u.n }))
  return [...listed, ...typed].sort((a, b) => b.used - a.used || a.name.localeCompare(b.name))
}

/**
 * 0260 · The list a facility is picked from: the Ministry's hospitals and every name the clinic
 * already wrote, the ones used most first. Null: a database before 0260 (the name is typed).
 */
export function useHealthFacilities(enabled = true) {
  return useQuery({
    queryKey: ['health-facilities'],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<HealthFacility[] | null> => {
      if (!supabase) return sampleFacilities()
      const { data, error } = await supabase.rpc('health_facilities')
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return ((data ?? []) as HealthFacility[]).map((f) => ({ ...f, used: Number(f.used ?? 0) }))
    },
  })
}

/** Reads one visit's transfer once (the register's Print button). */
export async function fetchVisitTransfer(encounterId: string): Promise<Transfer | null> {
  if (!supabase) return sampleTransfers.get(encounterId) ?? null
  const { data, error } = await supabase.rpc('visit_transfer', { p_encounter_id: encounterId })
  if (error) throw apiError(error)
  return toTransfer(data)
}

/** The register of transfers of a period (both days included, yyyy-mm-dd), newest first. */
export async function fetchTransfers(from: string, to: string): Promise<Transfer[]> {
  if (!supabase) {
    seedSample()
    return [...sampleTransfers.values()]
      .filter((t) => t.at.slice(0, 10) >= from && t.at.slice(0, 10) <= to)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((t) => ({ ...t, canRead: true, outcome: t.feedback?.outcome ?? null }))
  }
  const { data, error } = await supabase.rpc('transfers_list', { p_from: from, p_to: to })
  if (error) throw apiError(error)
  return ((data ?? []) as unknown[]).map(toTransfer).filter((t): t is Transfer => t !== null)
}

export function useTransferActions(encounterId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['visit', encounterId] })
    void qc.invalidateQueries({ queryKey: ['queue'] })
    void qc.invalidateQueries({ queryKey: ['patients'] })
    void qc.invalidateQueries({ queryKey: ['billing'] })
    void qc.invalidateQueries({ queryKey: ['beds'] })
    // a name written for the first time is on the list from now on
    void qc.invalidateQueries({ queryKey: ['health-facilities'] })
  }
  /** Records the transfer and closes the clinical part of the visit. */
  const transfer = useMutation({
    mutationFn: async (i: {
      details: TransferDetails
      bill: TransferBill
      /** Sample mode only: who the patient is and what is owed. */
      sample?: { patientId: string; patient: string; fileNumber: string; due: number }
    }): Promise<Transfer> => {
      if (!supabase) {
        seedSample()
        const t: Transfer = {
          id: `trf-${++sampleSeq}`,
          number: `TRF-${new Date().getFullYear()}-${String(sampleSeq).padStart(6, '0')}`,
          encounterId,
          patientId: i.sample?.patientId ?? '',
          patient: i.sample?.patient ?? '',
          fileNumber: i.sample?.fileNumber ?? '',
          visitReference: null,
          at: new Date().toISOString(),
          arrivedAt: new Date(Date.now() - 90 * 60_000).toISOString(),
          ...fromDetails(i.details),
          fromUnit: i.details.fromUnit.trim() || 'consultation',
          bill: i.bill,
          due: i.sample?.due ?? 0,
          by: SAMPLE_WRITER,
          byPhone: '0788 300 114',
          correctedAt: null,
          correctedBy: null,
          answered: false,
          feedback: null,
          address: null,
          full: true,
          patientDoc: null,
        }
        sampleTransfers.set(encounterId, t)
        return t
      }
      const { data, error } = await supabase.rpc('transfer_patient', {
        p_encounter_id: encounterId,
        p_details: toJson(i.details),
        p_bill: i.bill,
      })
      if (error) throw apiError(error)
      return toTransfer(data) as Transfer
    },
    onSuccess: refresh,
  })
  /** A mistake on the note corrected (its writer or the manager). */
  const correct = useMutation({
    mutationFn: async (i: { id: string; details: TransferDetails }): Promise<Transfer> => {
      if (!supabase) {
        const old = sampleTransfers.get(encounterId)
        if (!old) throw new Error('transfer note not found')
        const t: Transfer = {
          ...old,
          ...fromDetails(i.details),
          fromUnit: i.details.fromUnit.trim() || old.fromUnit,
          correctedAt: new Date().toISOString(),
          correctedBy: SAMPLE_WRITER.name,
        }
        sampleTransfers.set(encounterId, t)
        return t
      }
      const { data, error } = await supabase.rpc('update_transfer', {
        p_id: i.id,
        p_details: toJson(i.details),
      })
      if (error) throw apiError(error)
      return toTransfer(data) as Transfer
    },
    onSuccess: refresh,
  })
  /** 0258 · The receiving facility's answer, typed in from the paper that came back. */
  const answer = useMutation({
    mutationFn: async (i: { id: string; feedback: FeedbackDetails }): Promise<Transfer> => {
      if (!supabase) {
        const old = sampleTransfers.get(encounterId)
        if (!old) throw new Error('transfer note not found')
        const t: Transfer = {
          ...old,
          answered: true,
          feedback: {
            ...feedbackJson(i.feedback),
            recordedAt: new Date().toISOString(),
            recordedBy: SAMPLE_WRITER.name,
          },
        }
        sampleTransfers.set(encounterId, t)
        return t
      }
      const { data, error } = await supabase.rpc('record_transfer_feedback', {
        p_id: i.id,
        p_feedback: feedbackJson(i.feedback),
      })
      if (error) throw apiError(error)
      return toTransfer(data) as Transfer
    },
    onSuccess: refresh,
  })
  return { transfer, correct, answer }
}

/** A saved transfer back into the form (to correct it). */
export const detailsOf = (t: Transfer): TransferDetails => ({
  facility: t.facility,
  department: t.department ?? '',
  urgency: t.urgency,
  reason: t.reason ?? '',
  diagnosis: t.diagnosis ?? '',
  findings: t.findings ?? '',
  vitals: t.vitals ?? '',
  tests: t.tests ?? '',
  treatment: t.treatment ?? '',
  condition: t.condition ?? '',
  transport: t.transport ?? '',
  transportNote: t.transportNote ?? '',
  fromUnit: t.fromUnit ?? '',
  escort: t.escort ?? '',
  contact: t.contact ?? '',
  contactPhone: t.contactPhone ?? '',
  calledAt: t.calledAt ?? '',
  ambulanceAt: t.ambulanceAt ?? '',
  departedAt: t.departedAt ?? '',
  caregiver: t.caregiver ?? '',
  caregiverPhone: t.caregiverPhone ?? '',
  disability: t.disability ?? '',
  form: t.form ?? 'general',
  extra: { ...(t.extra ?? {}) },
})

/** A saved answer back into its form (to change it), or an empty one. */
export const feedbackOf = (f: TransferFeedback | null | undefined): FeedbackDetails => ({
  seenOn: f?.seenOn ?? '',
  dischargedOn: f?.dischargedOn ?? '',
  diagnosis: f?.diagnosis ?? '',
  treatment: f?.treatment ?? '',
  outcome: f?.outcome ?? '',
  recommendations: f?.recommendations ?? '',
  referBackTo: f?.referBackTo ?? '',
  contact: f?.contact ?? '',
  provider: f?.provider ?? '',
  qualification: f?.qualification ?? '',
})
