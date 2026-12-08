import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'
import type { DocPatient, DocPerson } from './patients'
import type { TransferAddress } from './transfers'
import type { Station } from './visits'

/**
 * 0259 · The internal transfer (the Ministry of Health's Internal Transfer Form, Facility transfer
 * forms 2020; Frank, 2026-12-08: "you may establish it so that in our system we may have
 * something like this working really well"). A patient passed from one service of the clinic to
 * another with a written form, numbered ITF-YYYY-NNNNNN: the service that refers and the one that
 * receives, the staff contacted, why, the condition before the transfer, a disability, the
 * diagnosis, the treatments going on; who refers, who receives and when.
 * Live: transfer_inside, receive_internal_transfer, update_internal_transfer,
 * visit_internal_transfers, internal_transfers_list (migration 20270322).
 */
export interface InsideDetails {
  reason: string
  condition: string
  disability: string
  diagnosis: string
  treatments: string
}

export interface InsideTransfer {
  id: string
  number: string
  encounterId: string
  patientId: string
  patient: string
  fileNumber: string
  visitReference: string | null
  at: string
  fromStation: Station
  /** The department of who refers, by its name on the day. */
  fromUnit: string | null
  toStation: Station
  /** The service that receives ('consultation', 'dental', 'nursing'…). */
  toService: string | null
  /** The colleague the patient was sent to by name (the form's "staff contacted"). */
  toUser: string | null
  toUserPhone?: string | null
  reason: string
  by: DocPerson | null
  byPhone?: string | null
  receivedBy: DocPerson | null
  receivedByPhone?: string | null
  receivedAt: string | null
  correctedAt: string | null
  correctedBy: string | null
  /** The reader works in the receiving service and may say "received". */
  mayReceive: boolean
  mayCorrect: boolean
  /** False: who sent the patient where and why, not the clinical words. */
  full: boolean
  condition?: string | null
  disability?: string | null
  diagnosis?: string | null
  treatments?: string | null
  kin?: string | null
  kinPhone?: string | null
  address?: TransferAddress | null
  patientDoc?: Partial<DocPatient> | null
  /** The register only: may the reader open (and print) this form? */
  canRead?: boolean
}

const toInside = (v: unknown): InsideTransfer | null => {
  if (!v || typeof v !== 'object') return null
  const d = v as InsideTransfer
  return {
    ...d,
    full: d.full === true,
    mayReceive: d.mayReceive === true,
    mayCorrect: d.mayCorrect === true,
  }
}
const list = (data: unknown): InsideTransfer[] =>
  ((data ?? []) as unknown[]).map(toInside).filter((t): t is InsideTransfer => t !== null)

const detailsJson = (d: InsideDetails) => ({
  reason: d.reason.trim(),
  condition: d.condition.trim() || null,
  disability: d.disability.trim() || null,
  diagnosis: d.diagnosis.trim() || null,
  treatments: d.treatments.trim() || null,
})

// ---------------------------------------------------------------- sample mode (no Supabase)
const sampleRows: InsideTransfer[] = []
let sampleSeq = 0
const SAMPLE_WRITER: DocPerson = {
  id: 'u-doc',
  name: 'Dr. Mukamana Béatrice',
  role: 'doctor',
  specialty: 'General practitioner',
  registrationNo: '2017/0458',
  registrationBody: 'RMDC',
}
const SAMPLE_RECEIVER: DocPerson = {
  id: 'u-nur',
  name: 'Nyirahabimana Claudine',
  role: 'nurse',
  specialty: null,
  registrationNo: 'A1/2031',
  registrationBody: 'NCNM',
}
let sampleSeeded = false
function seedSample() {
  if (sampleSeeded) return
  sampleSeeded = true
  const at = new Date()
  at.setDate(at.getDate() - 1)
  at.setHours(11, 5, 0, 0)
  const received = new Date(at.getTime() + 6 * 60_000)
  sampleRows.push({
    id: 'itf-s1',
    number: `ITF-${at.getFullYear()}-000001`,
    encounterId: 'sample-itf-1',
    patientId: 'p-131',
    patient: 'Habimana Eric',
    fileNumber: 'MMC-000131',
    visitReference: null,
    at: at.toISOString(),
    fromStation: 'consultation',
    fromUnit: 'General medicine',
    toStation: 'nursing',
    toService: 'nursing',
    toUser: SAMPLE_RECEIVER.name,
    toUserPhone: '0788 300 102',
    reason: 'Needs a drip and to be watched for some hours.',
    by: SAMPLE_WRITER,
    byPhone: '0788 300 114',
    receivedBy: SAMPLE_RECEIVER,
    receivedByPhone: '0788 300 102',
    receivedAt: received.toISOString(),
    correctedAt: null,
    correctedBy: null,
    mayReceive: false,
    mayCorrect: true,
    full: true,
    condition: 'Weak, fever 39.2 °C, drinks little.',
    disability: null,
    diagnosis: 'Severe malaria',
    treatments: 'Artesunate IV, first dose given at 10:50.',
    kin: null,
    kinPhone: null,
    address: null,
    patientDoc: null,
  })
  sampleSeq = sampleRows.length
}

const KEY = (encounterId: string) => ['visit', encounterId, 'inside-transfers'] as const

/** The internal transfers of a visit, oldest first (none on a database before 0259). */
export function useVisitInsideTransfers(encounterId: string, enabled = true) {
  return useQuery({
    queryKey: KEY(encounterId),
    enabled: enabled && !!encounterId,
    queryFn: async (): Promise<InsideTransfer[]> => {
      if (!supabase) return sampleRows.filter((r) => r.encounterId === encounterId)
      const { data, error } = await supabase.rpc('visit_internal_transfers', {
        p_encounter_id: encounterId,
      })
      if (error) {
        if (isMissingFunction(error)) return []
        throw apiError(error)
      }
      return list(data)
    },
  })
}

/** Reads one visit's internal transfers once (the register's Print button). */
export async function fetchVisitInsideTransfers(encounterId: string): Promise<InsideTransfer[]> {
  if (!supabase) {
    seedSample()
    return sampleRows.filter((r) => r.encounterId === encounterId)
  }
  const { data, error } = await supabase.rpc('visit_internal_transfers', {
    p_encounter_id: encounterId,
  })
  if (error) throw apiError(error)
  return list(data)
}

/** The register of internal transfers of a period (both days included), newest first. */
export async function fetchInsideTransfers(from: string, to: string): Promise<InsideTransfer[]> {
  if (!supabase) {
    seedSample()
    return sampleRows
      .filter((t) => t.at.slice(0, 10) >= from && t.at.slice(0, 10) <= to)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((t) => ({ ...t, canRead: true }))
  }
  const { data, error } = await supabase.rpc('internal_transfers_list', { p_from: from, p_to: to })
  if (error) throw apiError(error)
  return list(data)
}

export function useInsideTransferActions(encounterId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['visit', encounterId] })
    void qc.invalidateQueries({ queryKey: ['routing', encounterId] })
    void qc.invalidateQueries({ queryKey: ['queue'] })
    void qc.invalidateQueries({ queryKey: ['visit'] })
    void qc.invalidateQueries({ queryKey: ['access'] })
  }
  /** Sends the patient to the other service (as "Where next" does) and keeps the form. */
  const write = useMutation({
    mutationFn: async (i: {
      from: Station
      to: Station
      toUser?: string | null
      service?: string | null
      comeBack?: boolean
      details: InsideDetails
      /** Sample mode only: who the patient is, and the name of the colleague chosen. */
      sample?: { patientId: string; patient: string; fileNumber: string; toUserName?: string }
    }): Promise<InsideTransfer> => {
      if (!supabase) {
        seedSample()
        const t: InsideTransfer = {
          id: `itf-${++sampleSeq}`,
          number: `ITF-${new Date().getFullYear()}-${String(sampleSeq).padStart(6, '0')}`,
          encounterId,
          patientId: i.sample?.patientId ?? '',
          patient: i.sample?.patient ?? '',
          fileNumber: i.sample?.fileNumber ?? '',
          visitReference: null,
          at: new Date().toISOString(),
          fromStation: i.from,
          fromUnit: 'General medicine',
          toStation: i.to,
          toService: i.service ?? i.to,
          toUser: i.sample?.toUserName ?? null,
          ...detailsJson(i.details),
          by: SAMPLE_WRITER,
          byPhone: '0788 300 114',
          receivedBy: null,
          receivedAt: null,
          correctedAt: null,
          correctedBy: null,
          // the sample clinic has one person at the keyboard: they may also say "received"
          mayReceive: true,
          mayCorrect: true,
          full: true,
          patientDoc: null,
        }
        sampleRows.push(t)
        return t
      }
      const { data, error } = await supabase.rpc('transfer_inside', {
        p_encounter_id: encounterId,
        p_from: i.from,
        p_to: i.to,
        p_details: detailsJson(i.details),
        p_to_user: i.toUser ?? null,
        p_return: !!i.comeBack,
        p_service: i.service ?? null,
      })
      if (error) throw apiError(error)
      return toInside(data) as InsideTransfer
    },
    onSuccess: refresh,
  })
  /** "Received": said by who works in the service the patient was transferred to. */
  const receive = useMutation({
    mutationFn: async (id: string): Promise<void> => {
      if (!supabase) {
        const r = sampleRows.find((x) => x.id === id)
        if (r) {
          r.receivedBy = SAMPLE_RECEIVER
          r.receivedAt = new Date().toISOString()
          r.mayReceive = false
        }
        return
      }
      const { error } = await supabase.rpc('receive_internal_transfer', { p_id: id })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })
  /** A mistake on the form corrected (its writer or the manager). */
  const correct = useMutation({
    mutationFn: async (i: { id: string; details: InsideDetails }): Promise<void> => {
      if (!supabase) {
        const r = sampleRows.find((x) => x.id === i.id)
        if (r)
          Object.assign(r, detailsJson(i.details), {
            correctedAt: new Date().toISOString(),
            correctedBy: SAMPLE_WRITER.name,
          })
        return
      }
      const { error } = await supabase.rpc('update_internal_transfer', {
        p_id: i.id,
        p_details: detailsJson(i.details),
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })
  return { write, receive, correct }
}

/** A saved form back into its fields (to correct it). */
export const insideDetailsOf = (t: InsideTransfer): InsideDetails => ({
  reason: t.reason ?? '',
  condition: t.condition ?? '',
  disability: t.disability ?? '',
  diagnosis: t.diagnosis ?? '',
  treatments: t.treatments ?? '',
})
