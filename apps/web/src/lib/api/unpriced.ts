/**
 * 0233 · A test that has no price. The owner: "when it has no price on any list or the usual
 * cash price the lab technician may have an option to add it on the bill and enters the price,
 * and if an insurance may cover that test or if it is exceptional; and when he adds a price like
 * that it must be saved when he confirms that it is the official price".
 *   - useUnpricedTests: the tests of the uploaded lists that have no price, offered to whoever
 *     asks for tests (they were hidden before);
 *   - useUnpricedOrders: the orders asked for without a price and still off the bill, by order;
 *   - usePriceTestOrder: the desk that does the test gives its price; the line goes on the bill.
 * A database before this change answers "no such function": nothing is offered, as before.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { Treatment } from './catalogue'
import { apiError, isMissingFunction } from './errors'
import { sampleLabExams } from './lab-catalogue'

const TESTS_KEY = ['unpriced', 'tests'] as const
/** What the id of an exam without a test starts with, in the lists of tests to ask for. */
export const EXAM = 'exam:'
const ORDERS_KEY = ['unpriced', 'orders'] as const

/** An order waiting for its price, as the worklist shows it. */
export interface UnpricedOrder {
  id: string
  encounterId: string
  serviceId: string
  test: string
  /** The visit's insurer (null: the patient pays). */
  insurer: string | null
  /** What the insurer's plan pays of a laboratory line, in percent (null without an insurer). */
  planPct: number | null
  billOpen: boolean
  /** 0239: asked for while its exam was a standard exam on none of the clinic's lists. */
  standard?: boolean
}

/** A test without a price, in the shape the pickers list treatments in. */
const asTreatment = (r: Record<string, unknown>): Treatment => ({
  // 0238: an exam no test leads to yet is asked for as itself ("exam:" + its code); its test is
  // made when it is first asked for (examTest)
  id: r.id ? String(r.id) : `${EXAM}${String(r.exam ?? r.code)}`,
  examCode: (r.exam as string | null) ?? null,
  formName: (r.examName as string | null) ?? null,
  standard: r.standard === true,
  code: String(r.code ?? ''),
  nameEn: String(r.nameEn ?? ''),
  nameKin: (r.nameKin as string | null) ?? null,
  nameFr: (r.nameFr as string | null) ?? null,
  group: r.station === 'ultrasound' ? 'imaging' : 'lab',
  categoryId: `group:${r.station === 'ultrasound' ? 'imaging' : 'lab'}`,
  orderStation: (r.station as Treatment['orderStation']) ?? 'laboratory',
  bookingCategory: null,
  cashPrice: null,
  payerPrices: {},
  maxDiscountPct: 0,
  allowManualPrice: false,
  active: false,
  departmentId: null,
  departmentName: null,
  departmentIds: [],
  departmentNames: [],
  tariffCode: (r.tariffCode as string | null) ?? null,
  listPrice: null,
  ownPrice: null,
  listName: (r.list as string | null) ?? null,
})

const SAMPLE_GROUP_EXAMS = new Set(
  'ALT AST ALP GGT BILIRUBIN_TOTAL DBIL PROTEIN_TOTAL ALBUMIN UREA CREATININE SODIUM POTASSIUM CHLORIDE CHOLESTEROL_TOTAL HDL LDL TRIGLYCERIDES CO2_TOTAL TSH FT4 FT3 PT_INR APTT FIBRINOGEN'.split(
    ' ',
  ),
)
// sample mode: a few exams on none of the sample clinic's lists (0239)
const SAMPLE_STANDARD = new Set('FIBRINOGEN CO2_TOTAL GGT DNA_BANK HTLV_AB PTH IGF1'.split(' '))
// sample mode: one test of the Ministry's list without a price, and what is asked of it
const sampleTests: Treatment[] = [
  asTreatment({
    id: 'svc-unpriced-ks',
    code: 'RLTC-CHEM-124',
    nameEn: 'KETOSTEROIDS',
    station: 'laboratory',
    tariffCode: 'RLTC-CHEM-124',
    list: 'MoH tariff',
  }),
]
// two of the sample worklist's tests wait for a price: one of a patient who pays, one under an insurer
export const sampleUnpricedOrders: UnpricedOrder[] = [
  {
    id: 'lo-same-2',
    encounterId: 'e-1',
    serviceId: 'svc-unpriced-smear',
    test: 'Blood thin smear',
    insurer: null,
    planPct: null,
    billOpen: true,
    standard: true,
  },
  {
    id: 'lo-same-3',
    encounterId: 'e-1',
    serviceId: 'svc-unpriced-ks',
    test: 'Full blood count',
    insurer: 'RSSB (RAMA)',
    planPct: 85,
    billOpen: true,
  },
]
/** Sample mode: an order asked for without a price joins the list (the visit screen calls it). */
export function noteSampleUnpriced(o: UnpricedOrder) {
  if (!sampleUnpricedOrders.some((x) => x.id === o.id)) sampleUnpricedOrders.push(o)
}

/** The tests of the lists that have no price (they may be asked for; the desk gives the price). */
export function useUnpricedTests(enabled = true) {
  return useQuery({
    queryKey: TESTS_KEY,
    enabled,
    staleTime: 120_000,
    queryFn: async (): Promise<Treatment[]> => {
      if (!supabase) {
        // the exams of the six groups (and one more), as exams no test of the sample leads to
        const exams = await sampleLabExams()
        return [
          ...sampleTests,
          ...[...exams.values()]
            .filter((e) => SAMPLE_GROUP_EXAMS.has(e.code) || SAMPLE_STANDARD.has(e.code))
            .map((e) =>
              asTreatment({
                exam: e.code,
                code: e.code,
                nameEn: e.name,
                nameFr: e.nameFr,
                examName: e.name,
                station: 'laboratory',
                standard: SAMPLE_STANDARD.has(e.code),
              }),
            ),
        ]
      }
      const { data, error } = await supabase.rpc('unpriced_tests')
      if (error) {
        if (isMissingFunction(error)) return []
        throw apiError(error)
      }
      return (Array.isArray(data) ? data : []).map((r) => asTreatment(r as Record<string, unknown>))
    },
  })
}

/**
 * The test to ask for an exam that has none yet (an id starting with EXAM): the database gives
 * the one that opens it, or makes one named as the catalogue names it, without a price.
 */
export async function examTest(id: string): Promise<string> {
  if (!id.startsWith(EXAM)) return id
  if (!supabase) return id
  const { data, error } = await supabase.rpc('exam_test', { p_exam: id.slice(EXAM.length) })
  if (error) throw apiError(error)
  return String(data)
}

/** The orders still off the bill for want of a price, by order id. */
export function useUnpricedOrders(enabled = true) {
  return useQuery({
    queryKey: ORDERS_KEY,
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<Map<string, UnpricedOrder>> => {
      let rows: UnpricedOrder[] = sampleUnpricedOrders
      if (supabase) {
        const { data, error } = await supabase.rpc('unpriced_orders', { p_encounter: null })
        if (error) {
          if (isMissingFunction(error)) return new Map()
          throw apiError(error)
        }
        rows = (Array.isArray(data) ? data : []).map((x) => {
          const r = x as Record<string, unknown>
          return {
            id: String(r.id),
            encounterId: String(r.encounterId),
            serviceId: String(r.serviceId),
            test: String(r.test ?? ''),
            insurer: (r.insurer as string | null) ?? null,
            planPct: r.planPct == null ? null : Number(r.planPct),
            billOpen: r.billOpen !== false,
            standard: r.standard === true,
          }
        })
      }
      return new Map(rows.map((r) => [r.id, r]))
    },
  })
}

export interface PriceTestInput {
  id: string
  price: number
  /** On an insurer's visit: the insurer pays its plan's share (false: the patient pays all). */
  covered: boolean
  /** The price becomes the clinic's own for this test from now on. */
  keep: boolean
}

/** The desk that does the test gives its price: the line goes on the visit's bill. */
export function usePriceTestOrder() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: PriceTestInput) => {
      if (!supabase) {
        const at = sampleUnpricedOrders.findIndex((x) => x.id === i.id)
        if (at >= 0) sampleUnpricedOrders.splice(at, 1)
        return
      }
      const { error } = await supabase.rpc('price_test_order', {
        p_request: i.id,
        p_price: i.price,
        p_covered: i.covered,
        p_keep: i.keep,
      })
      if (error) throw apiError(error)
    },
    // the bill has a new line; a price kept is the clinic's from now on (the pickers follow)
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['unpriced'] }),
        qc.invalidateQueries({ queryKey: ['visit'] }),
        qc.invalidateQueries({ queryKey: ['catalogue'] }),
        qc.invalidateQueries({ queryKey: ['lab'] }),
      ]),
  })
}

/** The tests of ONE visit still waiting for their price (0235: they hold its bill open). */
export function useVisitUnpriced(encounterId: string | null | undefined): UnpricedOrder[] {
  const { data } = useUnpricedOrders(!!encounterId)
  if (!data || !encounterId) return []
  return [...data.values()].filter((o) => o.encounterId === encounterId)
}

/** The test is left uncharged, with the reason: it stops holding the bill (cashier, manager). */
export function useReleaseUnpriced() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: { id: string; reason: string }) => {
      if (!supabase) {
        const at = sampleUnpricedOrders.findIndex((x) => x.id === i.id)
        if (at >= 0) sampleUnpricedOrders.splice(at, 1)
        return
      }
      const { error } = await supabase.rpc('release_unpriced_order', {
        p_request: i.id,
        p_reason: i.reason,
      })
      if (error) throw apiError(error)
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['unpriced'] }),
        qc.invalidateQueries({ queryKey: ['visit'] }),
        qc.invalidateQueries({ queryKey: ['lab'] }),
      ]),
  })
}
