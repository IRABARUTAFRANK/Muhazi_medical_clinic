import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'
import type { DocPatient, DocPerson } from './patients'

/**
 * 0255 · Transfer of a patient to another facility (Frank, 2026-12-08: "being able to print a
 * document to give, sign and write the transfer, so that it is an official operation, and we
 * record it in our system and mark the patient as left and his bill followed up or finished").
 * One transfer per visit, numbered TRF-YYYY-NNNNNN. Live: transfer_patient, update_transfer,
 * visit_transfer, transfers_list (migration 20270319).
 */
export const TRANSFER_URGENCIES = ['emergency', 'urgent', 'routine'] as const
export type TransferUrgency = (typeof TRANSFER_URGENCIES)[number]
export const TRANSFER_CONDITIONS = ['stable', 'watch', 'critical'] as const
export type TransferCondition = (typeof TRANSFER_CONDITIONS)[number]
export const TRANSFER_TRANSPORTS = ['ambulance', 'own', 'other'] as const
export type TransferTransport = (typeof TRANSFER_TRANSPORTS)[number]
/** 'pay': the patient pays at the cashier before leaving; 'owe': leaves now, the bill followed up. */
export type TransferBill = 'pay' | 'owe'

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
  facility: string
  department: string | null
  urgency: TransferUrgency
  transport: TransferTransport | null
  escort: string | null
  contact: string | null
  bill: TransferBill
  /** What was owed when the transfer was written (RWF). */
  due: number
  by: DocPerson | null
  correctedAt: string | null
  correctedBy: string | null
  /** False: the reader learns where the patient went, not what was found (no clinical words). */
  full: boolean
  reason?: string | null
  diagnosis?: string | null
  findings?: string | null
  vitals?: string | null
  tests?: string | null
  treatment?: string | null
  condition?: TransferCondition | null
  patientDoc?: Partial<DocPatient> | null
  /** The register only: may the reader open (and print) this note? */
  canRead?: boolean
}

const toTransfer = (v: unknown): Transfer | null => {
  if (!v || typeof v !== 'object') return null
  const d = v as Transfer
  return { ...d, due: Number(d.due ?? 0), full: d.full === true }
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
const fromDetails = (d: TransferDetails) => ({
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
  escort: d.escort.trim() || null,
  contact: d.contact.trim() || null,
})
const toJson = (d: TransferDetails) => fromDetails(d)

/** Sample mode: two earlier transfers, so the register is not empty the first time it opens. */
const sampleAt = (daysAgo: number, hour: number) => {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(hour, 20, 0, 0)
  return d.toISOString()
}
let sampleSeeded = false
function seedSample() {
  if (sampleSeeded) return
  sampleSeeded = true
  const year = new Date().getFullYear()
  const base = {
    visitReference: null,
    by: SAMPLE_WRITER,
    correctedAt: null,
    correctedBy: null,
    full: true,
    patientDoc: null,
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
      facility: 'Rwamagana Provincial Hospital',
      department: 'Surgery',
      urgency: 'emergency',
      transport: 'ambulance',
      escort: 'Nurse Uwase Claudine',
      contact: 'Dr. Nshimiyimana, surgeon on call',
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
      .map((t) => ({ ...t, canRead: true }))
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
          ...fromDetails(i.details),
          bill: i.bill,
          due: i.sample?.due ?? 0,
          by: SAMPLE_WRITER,
          correctedAt: null,
          correctedBy: null,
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
  return { transfer, correct }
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
  escort: t.escort ?? '',
  contact: t.contact ?? '',
})
