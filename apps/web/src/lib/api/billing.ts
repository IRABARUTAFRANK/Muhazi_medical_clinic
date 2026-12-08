import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Triage } from '@mmc/shared'
import { supabase } from '@/lib/supabase'
import { sampleVitalsOf } from './vitals'
import type { Sex, Station } from '@/lib/api/visits'
import { apiError, isMissingFunction, isMissingRelation, NotReadyError } from './errors'
import { catchUpBedDays } from './desk-ops'

/**
 * One visit on a station screen: who the patient is, the vitals from triage, who pays, and the
 * running bill (treatments with discounts and the patient / insurer split).
 * Live: `queue_board`, `visit_vitals`, `visit_bill`, `visit_charges`, `add_charge`,
 * `void_charge`, `set_visit_payer`, `finish_station`. Sample: in-memory stand-ins.
 */

export interface VisitHeader {
  encounterId: string
  patientId: string
  fileNumber: string
  name: string
  ageSex: string
  /** yyyy-mm-dd, for the documents (age printed in words). */
  birthDate?: string | null
  sex?: Sex
  triage: Triage | null
  ticket: string
  /** Open queue entries (stations the patient is currently expected at). */
  stations: Station[]
  /** A finished visit, shown read-only (when and by whom it was closed). */
  closed?: boolean
  closedAt?: string | null
  /** Why the patient left without paying (the manager's reason). */
  leftReason?: string | null
}

export interface Vital {
  /** The observation row (remove_vital takes it off the visit). */
  id: string
  code: string
  /** Null for a text measurement. */
  value: number | null
  unit: string | null
  /** The typed name of a custom measurement (code custom_…), or the manager's name for it. */
  label: string | null
  /** The words of a text measurement (0119); the figure is null then. */
  text: string | null
  /** When it was measured (may be earlier than when it was typed). */
  at: string
  /** Who measured (the nurse) and who typed it in, when known. */
  measuredBy?: string | null
  enteredBy?: string | null
}

export interface Charge {
  id: string
  description: string
  /** The treatment or medicine of the line (0115; absent on an older database). */
  serviceId?: string | null
  itemId?: string | null
  /** The cash price on the day, when the line is priced otherwise (an insurer's price). */
  cashPrice?: number | null
  quantity: number
  unitPrice: number
  listPrice: number
  discountPct: number
  discountReason: string | null
  coveragePct: number
  patientShare: number
  insurerShare: number
  office: Station
  enteredBy: string | null
  createdAt: string
  /** Changed for this patient (0139): how, why, by whom and when; null: the insurer's rule. */
  cover?: ChargeCover | null
  /**
   * Where the line comes from (0193 visit_charge_sources; absent on an older database): an order
   * of step 6 ('nurse_order'), a test ('service_request'), a hand-over, a bed stay, a medicine
   * given here; null: added on the bill. sourceId: that order, test…; doseId: the time of the
   * order it was made by; performedBy: who did it.
   */
  sourceType?: string | null
  sourceId?: string | null
  doseId?: string | null
  performedBy?: string | null
}

/** How one line of an insured visit is charged for this patient (0139). */
export type CoverMode = 'insurer' | 'not_covered' | 'private' | 'price' | 'coverage'
export interface ChargeCover {
  mode: Exclude<CoverMode, 'insurer'>
  reason: string | null
  by: string | null
  at: string | null
}

export interface VisitBill {
  invoiceId: string | null
  status: 'draft' | 'posted' | 'credited' | null
  payerId: string | null
  payerName: string | null
  total: number
  patientShare: number
  insurerShare: number
  /** What the patient still owes (patient share minus payments). */
  balance: number
  paid: number
  /** Money given back (an overpaid bill, 0064). */
  refunded?: number
  /** Last payment: when and by whom (the green "paid" mark). */
  settledAt?: string | null
  settledBy?: string | null
  /** The invoice number (INV-YYYY-NNNNNN), once the bill has one. */
  invoiceNo?: string | null
  /** The patient's insurance member number for this visit (0084; null for cash or before). */
  memberNo?: string | null
  /** The insurer's cover in percent (the plan; 0084). */
  coveragePct?: number | null
  /** The latest payment, for a reprinted receipt (0084; null before or when nothing is paid). */
  lastPayment?: LastPayment | null
  charges: Charge[]
}

/** The latest payment of a visit's bill. */
export interface LastPayment {
  /** RCT-YYYY-NNNNNN. */
  receiptNo: string | null
  /** The method code (cash, momo, airtel, card…): the receipt translates it. */
  method: string | null
  amount: number
  reference: string | null
  at: string | null
  cashier: string | null
}

const EMPTY_BILL: VisitBill = {
  invoiceId: null,
  status: null,
  payerId: null,
  payerName: null,
  total: 0,
  patientShare: 0,
  insurerShare: 0,
  balance: 0,
  paid: 0,
  charges: [],
}

// ---------------------------------------------------------------- sample mode
const sampleBills = new Map<string, VisitBill>()
let sampleReceiptSeq = 0
const sampleBill = (encounterId: string): VisitBill => {
  let b = sampleBills.get(encounterId)
  if (!b) {
    b = { ...EMPTY_BILL, invoiceId: `inv-${encounterId}`, status: 'draft', charges: [] }
    sampleBills.set(encounterId, b)
  }
  return b
}
const recompute = (b: VisitBill) => {
  b.total = b.charges.reduce((s, c) => s + Math.round(c.unitPrice * c.quantity), 0)
  b.insurerShare = b.charges.reduce((s, c) => s + c.insurerShare, 0)
  b.patientShare = b.total - b.insurerShare
  b.balance = b.patientShare - b.paid
}

/** Sample mode (0193): the bill line an order of step 6 makes when it is given or done. */
export function sampleOrderCharge(
  encounterId: string,
  c: {
    orderId: string
    doseId: string
    description: string
    itemId: string | null
    serviceId: string | null
    quantity: number
    total: number
    office: Station
    by: string | null
    byId: string | null
  },
) {
  const b = sampleBill(encounterId)
  const unitPrice = c.quantity > 0 ? c.total / c.quantity : c.total
  b.charges = [
    ...b.charges,
    {
      id: `c-${Math.random().toString(36).slice(2, 8)}`,
      description: c.description,
      serviceId: c.serviceId,
      itemId: c.itemId,
      cashPrice: null,
      quantity: c.quantity,
      unitPrice,
      listPrice: unitPrice,
      discountPct: 0,
      discountReason: null,
      coveragePct: 0,
      patientShare: c.total,
      insurerShare: 0,
      office: c.office,
      enteredBy: c.by,
      createdAt: new Date().toISOString(),
      sourceType: 'nurse_order',
      sourceId: c.orderId,
      doseId: c.doseId,
      performedBy: c.byId,
    },
  ]
  recompute(b)
}

/** Sample mode (0193): Undo takes the lines of those times off the bill; answers how many. */
export function sampleDropOrderCharges(encounterId: string, doseIds: readonly string[]): number {
  const b = sampleBills.get(encounterId)
  if (!b) return 0
  const before = b.charges.length
  b.charges = b.charges.filter((c) => !(c.doseId && doseIds.includes(c.doseId)))
  recompute(b)
  return before - b.charges.length
}

// ---------------------------------------------------------------- header + vitals
interface BoardRow {
  encounter_id: string
  patient_id: string
  file_number: string
  surname: string
  given_names: string
  sex: 'female' | 'male' | 'other' | 'unknown'
  birth_date: string | null
  triage_level: Triage | null
  ticket_no: string
  station: Station
  finished_at: string | null
}
const ageOf = (birth: string | null): string => {
  if (!birth) return '—'
  const b = new Date(birth)
  const now = new Date()
  let years = now.getFullYear() - b.getFullYear()
  if (now < new Date(now.getFullYear(), b.getMonth(), b.getDate())) years -= 1
  return years >= 2
    ? String(years)
    : `${Math.max(0, (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth())}m`
}
const sexLetter = { female: 'F', male: 'M', other: '', unknown: '' } as const

export function useVisitHeader(encounterId: string) {
  return useQuery({
    queryKey: ['visit', encounterId, 'header'],
    // another desk works on the same visit: keep it fresh while open
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<VisitHeader | null> => {
      if (!supabase) {
        // the past sample visit of Habimana Eric (0088, 0257): finished, read-only
        if (encounterId === 'e-8')
          return {
            encounterId,
            patientId: 'p-2',
            fileNumber: 'MMC-000131',
            name: 'Habimana Eric',
            ageSex: '8 M',
            birthDate: '2018-07-01',
            sex: 'male',
            triage: 'green',
            ticket: 'A-004',
            stations: [],
            closed: true,
            closedAt: '2026-08-20T10:05:00Z',
          }
        return {
          encounterId,
          patientId: 'p-sample',
          fileNumber: 'MMC-000124',
          name: 'Mukamana Alice',
          ageSex: '31 F',
          birthDate: '1995-03-12',
          sex: 'female',
          triage: 'yellow',
          ticket: 'A-012',
          stations: ['consultation'],
        }
      }
      const { data, error } = await supabase
        .from('queue_board')
        .select('*')
        .eq('encounter_id', encounterId)
        .order('queued_at')
      if (error) throw apiError(error)
      const rows = data as BoardRow[]
      const r = rows[0]
      if (!r) {
        // Not in the queue board: the visit is finished. Load it directly, read-only.
        const { data: e, error: e2 } = await supabase
          .from('encounter')
          .select(
            'id, status, closed_at, left_reason, triage_level, patient:patient_id(id, file_number, surname, given_names, sex, birth_date)',
          )
          .eq('id', encounterId)
          .maybeSingle()
        if (e2) throw new Error(e2.message)
        if (!e) return null
        const p = (Array.isArray(e.patient) ? e.patient[0] : e.patient) as {
          id: string
          file_number: string
          surname: string
          given_names: string
          sex: BoardRow['sex']
          birth_date: string | null
        } | null
        if (!p) return null
        const { data: first } = await supabase
          .from('queue_entry')
          .select('ticket_no')
          .eq('encounter_id', encounterId)
          .order('created_at')
          .limit(1)
        return {
          encounterId,
          patientId: p.id,
          fileNumber: p.file_number,
          name: `${p.surname} ${p.given_names}`,
          ageSex: `${ageOf(p.birth_date)} ${sexLetter[p.sex]}`.trim(),
          birthDate: p.birth_date,
          sex: p.sex,
          triage: (e.triage_level as Triage | null) ?? null,
          ticket: (first?.[0] as { ticket_no: string } | undefined)?.ticket_no ?? '—',
          stations: [],
          closed: e.status !== 'open',
          closedAt: e.closed_at as string | null,
          leftReason: (e.left_reason as string | null) ?? null,
        }
      }
      return {
        encounterId,
        patientId: r.patient_id,
        fileNumber: r.file_number,
        name: `${r.surname} ${r.given_names}`,
        ageSex: `${ageOf(r.birth_date)} ${sexLetter[r.sex]}`.trim(),
        birthDate: r.birth_date,
        sex: r.sex,
        triage: r.triage_level,
        ticket: r.ticket_no,
        stations: rows.filter((x) => !x.finished_at).map((x) => x.station),
      }
    },
  })
}

export function useVisitVitals(encounterId: string) {
  return useQuery({
    queryKey: ['visit', encounterId, 'vitals'],
    // another desk works on the same visit: keep it fresh while open
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
    enabled: encounterId !== '',
    queryFn: async (): Promise<Vital[]> => {
      if (!supabase) return sampleVitalsOf(encounterId)
      // 0119: visit_measurements also carries the words of a text measurement; a database
      // before it has visit_vitals only
      let { data, error } = await supabase
        .from('visit_measurements')
        .select('*')
        .eq('encounter_id', encounterId)
      if (error && isMissingRelation(error))
        ({ data, error } = await supabase
          .from('visit_vitals')
          .select('id, code, value_num, unit, label, effective_at, measured_by, entered_by')
          .eq('encounter_id', encounterId))
      if (error) throw apiError(error)
      return (
        data as {
          id: string | null
          label: string | null
          code: string
          value_num: number | string | null
          value_text?: string | null
          unit: string | null
          effective_at: string
          measured_by: string | null
          entered_by: string | null
        }[]
      ).map((v) => ({
        // a database older than 0102 has no id (nothing to remove) and no label
        id: v.id ?? `${v.code}@${v.effective_at}`,
        code: v.code,
        value: v.value_num == null ? null : Number(v.value_num),
        unit: v.unit,
        label: v.label ?? null,
        text: v.value_text ?? null,
        at: v.effective_at,
        measuredBy: v.measured_by,
        enteredBy: v.entered_by,
      }))
    },
  })
}

// ---------------------------------------------------------------- bill
interface BillRow {
  invoice_id: string
  status: 'draft' | 'posted' | 'credited'
  payer_id: string | null
  payer_name: string | null
  total: number | string
  patient_share: number | string
  insurer_share: number | string
  balance: number | string | null
  paid: number | string | null
  refunded?: number | string | null
  number: string | null
  settled_at?: string | null
  settled_by?: string | null
  /** 0084 (absent before). */
  member_no?: string | null
  coverage_pct?: number | string | null
  receipt_no?: string | null
  receipt_method?: string | null
  receipt_amount?: number | string | null
  receipt_reference?: string | null
}
interface ChargeRow {
  id: string
  description: string
  quantity: number | string
  unit_price: number | string
  list_price: number | string | null
  discount_pct: number | string
  discount_reason: string | null
  coverage_pct: number | string
  patient_share: number | string
  insurer_share: number | string
  office: Station
  entered_by_name: string | null
  created_at: string
  /** 0115 (absent before). */
  service_id?: string | null
  item_id?: string | null
  cash_price?: number | string | null
}

export function useVisitBill(encounterId: string) {
  return useQuery({
    queryKey: ['visit', encounterId, 'bill'],
    // another desk works on the same visit: keep it fresh while open
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<VisitBill> => {
      if (!supabase) return { ...sampleBill(encounterId) }
      // 0197: the bed days that are due are on the bill before it is read
      await catchUpBedDays(encounterId)
      const [{ data: bill, error: be }, { data: lines, error: le }, covers, sources] =
        await Promise.all([
          supabase.from('visit_bill').select('*').eq('encounter_id', encounterId).maybeSingle(),
          supabase
            .from('visit_charges')
            .select('*')
            .eq('encounter_id', encounterId)
            .order('created_at'),
          // what was changed for this patient (0139; nothing on an older database)
          supabase
            .from('visit_charge_covers')
            .select('id, cover_mode, cover_reason, cover_by_name, cover_at')
            .eq('encounter_id', encounterId)
            .not('cover_mode', 'is', null),
          // where each line comes from (0193; nothing on an older database)
          supabase
            .from('visit_charge_sources')
            .select('id, source_type, source_id, nurse_order_dose_id, performed_by')
            .eq('encounter_id', encounterId),
        ])
      if (be) throw new Error(be.message)
      if (le) throw new Error(le.message)
      const sourceOf = new Map(
        ((sources.error ? [] : sources.data) ?? []).map((s) => [
          String(s.id),
          {
            sourceType: (s.source_type as string | null) ?? null,
            sourceId: (s.source_id as string | null) ?? null,
            doseId: (s.nurse_order_dose_id as string | null) ?? null,
            performedBy: (s.performed_by as string | null) ?? null,
          },
        ]),
      )
      const coverOf = new Map(
        ((covers.error ? [] : covers.data) ?? []).map((c) => [
          String(c.id),
          {
            mode: c.cover_mode as ChargeCover['mode'],
            reason: (c.cover_reason as string | null) ?? null,
            by: (c.cover_by_name as string | null) ?? null,
            at: (c.cover_at as string | null) ?? null,
          },
        ]),
      )
      const b = bill as BillRow | null
      return {
        invoiceId: b?.invoice_id ?? null,
        status: b?.status ?? null,
        payerId: b?.payer_id ?? null,
        payerName: b?.payer_name ?? null,
        total: Number(b?.total ?? 0),
        patientShare: Number(b?.patient_share ?? 0),
        insurerShare: Number(b?.insurer_share ?? 0),
        balance: Number(b?.balance ?? b?.patient_share ?? 0),
        paid: Number(b?.paid ?? 0),
        refunded: Number(b?.refunded ?? 0),
        settledAt: b?.settled_at ?? null,
        settledBy: b?.settled_by ?? null,
        invoiceNo: b?.number ?? null,
        memberNo: b?.member_no ?? null,
        coveragePct: b?.coverage_pct == null ? null : Number(b.coverage_pct),
        lastPayment:
          b && b.receipt_amount != null
            ? {
                receiptNo: b.receipt_no ?? null,
                method: b.receipt_method ?? null,
                amount: Number(b.receipt_amount),
                reference: b.receipt_reference ?? null,
                at: b.settled_at ?? null,
                cashier: b.settled_by ?? null,
              }
            : null,
        charges: ((lines ?? []) as ChargeRow[]).map((c) => ({
          id: c.id,
          description: c.description,
          serviceId: c.service_id ?? null,
          itemId: c.item_id ?? null,
          cashPrice: c.cash_price == null ? null : Number(c.cash_price),
          quantity: Number(c.quantity),
          unitPrice: Number(c.unit_price),
          listPrice: Number(c.list_price ?? c.unit_price),
          discountPct: Number(c.discount_pct),
          discountReason: c.discount_reason,
          coveragePct: Number(c.coverage_pct),
          patientShare: Number(c.patient_share),
          insurerShare: Number(c.insurer_share),
          office: c.office,
          enteredBy: c.entered_by_name,
          createdAt: c.created_at,
          cover: coverOf.get(c.id) ?? null,
          ...sourceOf.get(c.id),
        })),
      }
    },
  })
}

// ---------------------------------------------------------------- actions
export interface AddChargeInput {
  encounterId: string
  office: Station
  /** A treatment, or a medicine / supply (one of the two). */
  serviceId?: string
  itemId?: string
  /** Sample mode needs the description and price; live mode resolves them in the database. */
  description?: string
  listPrice?: number
  quantity: number
  discountPct: number
  discountReason?: string
  /** A different price per unit (allowed when the treatment permits it, or for the manager). */
  manualPrice?: number | null
  coveragePct?: number
  /** Sample mode: the cash price, when the line is priced at the insurer's. */
  cashPrice?: number | null
  /** The cash price was confirmed with the insurer (the 'ask' rule, 0115). */
  confirm?: boolean
  /** 0147: how the insurer is charged for this line, chosen while adding it (change_charge_cover
   *  right after the line is added; needs charge.override). */
  cover?: { mode: CoverMode; value?: number | null; reason: string }
}

export function useBillingActions(encounterId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['visit', encounterId] })
    void qc.invalidateQueries({ queryKey: ['queue'] })
    // who may work on the visit and where it goes change with it
    void qc.invalidateQueries({ queryKey: ['access', encounterId] })
    void qc.invalidateQueries({ queryKey: ['routing', encounterId] })
  }

  const addCharge = useMutation({
    mutationFn: async (input: AddChargeInput) => {
      if (!supabase) {
        const b = sampleBill(encounterId)
        const unit =
          input.manualPrice != null
            ? input.manualPrice
            : Math.round(((input.listPrice ?? 0) * (100 - input.discountPct)) / 100)
        const total = Math.round(unit * input.quantity)
        const insurer = Math.round((total * (input.coveragePct ?? 0)) / 100)
        b.charges.push({
          id: `c-${Math.random().toString(36).slice(2, 8)}`,
          description: input.description ?? input.serviceId ?? input.itemId ?? '',
          serviceId: input.serviceId ?? null,
          itemId: input.itemId ?? null,
          cashPrice: input.cashPrice ?? null,
          quantity: input.quantity,
          unitPrice: unit,
          listPrice: input.listPrice ?? 0,
          discountPct: input.discountPct,
          discountReason: input.discountReason ?? null,
          coveragePct: input.coveragePct ?? 0,
          patientShare: total - insurer,
          insurerShare: insurer,
          office: input.office,
          enteredBy: null,
          createdAt: new Date().toISOString(),
        })
        // 0147: charged otherwise for this patient, chosen while adding
        if (input.cover && input.cover.mode !== 'insurer') {
          const c = b.charges[b.charges.length - 1]!
          const { mode, value } = input.cover
          let unit2 = c.unitPrice
          let pct = c.coveragePct
          if (mode === 'not_covered') pct = 0
          if (mode === 'private') {
            pct = 0
            unit2 = c.cashPrice ?? c.listPrice
          }
          if (mode === 'price') unit2 = Math.round(value ?? c.listPrice)
          if (mode === 'coverage') pct = value ?? pct
          const total2 = Math.round(unit2 * c.quantity)
          c.unitPrice = unit2
          c.coveragePct = pct
          c.insurerShare = Math.round((total2 * pct) / 100)
          c.patientShare = total2 - c.insurerShare
          c.cover = {
            mode,
            reason: input.cover.reason,
            by: 'Sample cashier',
            at: new Date().toISOString(),
          }
        }
        recompute(b)
        return
      }
      const { data, error } = await supabase.rpc(
        input.confirm ? 'add_charge_confirmed' : 'add_charge',
        {
          p_encounter_id: encounterId,
          p_office: input.office,
          p_service_id: input.serviceId ?? null,
          p_item_id: input.itemId ?? null,
          p_quantity: input.quantity,
          p_manual_price: input.manualPrice ?? null,
          p_manual_reason: input.manualPrice != null ? input.discountReason?.trim() || null : null,
          p_performed_by: null,
          p_entered_for: null,
          p_source_type: null,
          p_source_id: null,
          p_discount_pct: input.manualPrice != null ? 0 : input.discountPct,
          p_discount_reason:
            input.manualPrice != null ? null : input.discountReason?.trim() || null,
        },
      )
      if (error) throw apiError(error)
      // 0147: the line is on the bill; now charged as chosen for this patient (audited, 0139)
      if (input.cover && input.cover.mode !== 'insurer' && typeof data === 'string') {
        const r = await supabase.rpc('change_charge_cover', {
          p_line: data,
          p_mode: input.cover.mode,
          p_value: input.cover.value ?? null,
          p_reason: input.cover.reason,
        })
        if (r.error && isMissingFunction(r.error)) throw new NotReadyError()
        if (r.error) throw apiError(r.error)
      }
    },
    onSuccess: refresh,
  })

  const voidCharge = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      if (!supabase) {
        const b = sampleBill(encounterId)
        b.charges = b.charges.filter((c) => c.id !== id)
        recompute(b)
        return
      }
      const { error } = await supabase.rpc('void_charge', { p_line_id: id, p_reason: reason })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })

  /**
   * One line charged otherwise for this patient (0139): not covered, as a private patient, another
   * price or another coverage — or back to the insurer's rule. A reason is needed (not to go back).
   */
  const changeCover = useMutation({
    mutationFn: async ({
      id,
      mode,
      value,
      reason,
    }: {
      id: string
      mode: CoverMode
      value?: number | null
      reason?: string | null
    }) => {
      if (!supabase) {
        const b = sampleBill(encounterId)
        const c = b.charges.find((x) => x.id === id)
        if (!c) return
        const plan = b.coveragePct ?? 0
        let unit = c.listPrice
        let pct = plan
        if (mode === 'not_covered') pct = 0
        if (mode === 'private') {
          pct = 0
          unit = c.cashPrice ?? c.listPrice
        }
        if (mode === 'price') unit = Math.round(value ?? c.listPrice)
        if (mode === 'coverage') pct = value ?? plan
        const total = Math.round(unit * c.quantity)
        c.unitPrice = unit
        c.coveragePct = pct
        c.insurerShare = Math.round((total * pct) / 100)
        c.patientShare = total - c.insurerShare
        c.cover =
          mode === 'insurer'
            ? null
            : {
                mode,
                reason: reason?.trim() || null,
                by: 'Sample cashier',
                at: new Date().toISOString(),
              }
        recompute(b)
        return
      }
      const { error } = await supabase.rpc('change_charge_cover', {
        p_line: id,
        p_mode: mode,
        p_value: value ?? null,
        p_reason: reason?.trim() || null,
      })
      if (error && isMissingFunction(error)) throw new NotReadyError()
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })

  const setPayer = useMutation({
    mutationFn: async ({
      payerId,
      memberNumber,
      payerName,
      coveragePct,
    }: {
      payerId: string | null
      memberNumber?: string
      payerName?: string
      coveragePct?: number
    }) => {
      if (!supabase) {
        const b = sampleBill(encounterId)
        b.payerId = payerId
        b.payerName = payerId ? (payerName ?? null) : null
        b.memberNo = payerId ? memberNumber?.trim() || null : null
        b.coveragePct = payerId ? (coveragePct ?? null) : null
        for (const c of b.charges) {
          const total = Math.round(c.unitPrice * c.quantity)
          c.coveragePct = payerId ? (coveragePct ?? 0) : 0
          c.insurerShare = Math.round((total * c.coveragePct) / 100)
          c.patientShare = total - c.insurerShare
        }
        recompute(b)
        return
      }
      const { error } = await supabase.rpc('set_visit_payer', {
        p_encounter_id: encounterId,
        p_payer_id: payerId,
        p_member_number: memberNumber?.trim() || null,
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })

  const finishStation = useMutation({
    mutationFn: async ({ station, next }: { station: Station; next: Station | null }) => {
      if (!supabase) return
      const { error } = await supabase.rpc('finish_station', {
        p_encounter_id: encounterId,
        p_station: station,
        p_next: next,
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })

  /** Several desks at once: the patient waits at each, the first doctor free takes them. */
  const sendTo = useMutation({
    mutationFn: async ({ station, next }: { station: Station; next: Station[] }) => {
      if (!supabase) return
      const { error } = await supabase.rpc('send_to_stations', {
        p_encounter_id: encounterId,
        p_station: station,
        p_next: next,
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })

  const takePayment = useMutation({
    mutationFn: async ({
      method,
      amount,
      reference,
      phone,
    }: {
      method: 'cash' | 'momo' | 'airtel'
      amount: number
      reference?: string
      phone?: string
    }): Promise<{
      balance: number
      number: string | null
      status: string
      /** The visit ended with this payment (nothing else left to do). */
      closed: boolean
      receipt: string | null
    }> => {
      if (!supabase) {
        const b = sampleBill(encounterId)
        b.paid += amount
        recompute(b)
        if (b.balance <= 0) b.status = 'posted'
        if (b.balance <= 0) b.invoiceNo = 'INV-2026-000001'
        const receipt = `RCT-2026-${String(++sampleReceiptSeq).padStart(6, '0')}`
        b.lastPayment = {
          receiptNo: receipt,
          method,
          amount,
          reference: reference?.trim() || null,
          at: new Date().toISOString(),
          cashier: null,
        }
        b.settledAt = b.lastPayment.at
        return {
          balance: b.balance,
          number: b.balance <= 0 ? 'INV-2026-000001' : null,
          status: b.status ?? 'draft',
          closed: b.balance <= 0,
          receipt,
        }
      }
      const { data, error } = await supabase.rpc('take_payment', {
        p_encounter_id: encounterId,
        p_method: method,
        p_amount: amount,
        p_reference: reference?.trim() || null,
        p_payer_phone: phone?.trim() || null,
      })
      if (error) throw apiError(error)
      const r = data as {
        balance: number | string
        number: string | null
        status: string
        closed?: boolean
        receipt?: string | null
      }
      return {
        balance: Number(r.balance),
        number: r.number,
        status: r.status,
        closed: !!r.closed,
        receipt: r.receipt ?? null,
      }
    },
    onSuccess: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: ['home'] })
      void qc.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })

  /** Give back what an overpaid bill holds (a charge removed after payment). */
  const refund = useMutation({
    mutationFn: async (i: {
      method: 'cash' | 'momo' | 'airtel'
      amount: number
      reason: string
      reference?: string
    }) => {
      if (!supabase) {
        const b = sampleBill(encounterId)
        b.paid -= i.amount
        recompute(b)
        return
      }
      const { error } = await supabase.rpc('refund_payment', {
        p_encounter_id: encounterId,
        p_amount: i.amount,
        p_method: i.method,
        p_reason: i.reason,
        p_reference: i.reference?.trim() || null,
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })
  return {
    addCharge,
    voidCharge,
    changeCover,
    setPayer,
    finishStation,
    sendTo,
    takePayment,
    refund,
  }
}
