/**
 * 0223: the laboratory catalogue (lab_catalogue, lab_exam_detail, save_lab_range,
 * remove_lab_range, set_lab_finding, set_lab_units, set_lab_exam). Everyone signed in reads it;
 * the manager, whoever keeps the catalogue and the laboratory desk change it.
 * Sample mode: the research file itself (supabase/lab-catalogue/catalogue.json), fetched once and
 * changed in memory. A database before 0223: `ready: false` and the page says so.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
// the research file as a static asset: fetched in sample mode only, never parsed by the compiler
import sampleUrl from '../../../../../supabase/lab-catalogue/catalogue.json?url'
import {
  labFold,
  type LabCatalogue,
  type LabExamDetail,
  type LabFinding,
  type LabRange,
} from '@/lib/lab-catalogue'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'

const LIST_KEY = ['lab-catalogue'] as const
const examKey = (code: string) => ['lab-catalogue', 'exam', code] as const

// ---------------------------------------------------------------- sample mode
interface RawExam {
  panelCode: string
  name: string
  nameFr: string
  aliases: string[]
  discipline: string
  specimen: string
  method: string
  format: string
  where: 'clinic' | 'referral'
  loinc: string | null
  conclusion: string
  notes?: string
  form?: string
  ministry: { code: string; name: string; clinicPrice: number | null }[]
  parameters: (Record<string, unknown> & {
    code: string
    name: string
    scale: LabFinding['scale']
  })[]
}
let sample: Promise<{ exams: Map<string, LabExamDetail>; cat: LabCatalogue }> | null = null
const loadSample = () =>
  (sample ??= fetch(sampleUrl)
    .then((r) => r.json())
    .then((raw: { exams: RawExam[]; profiles: LabCatalogue['profiles'] }) => {
      const exams = new Map<string, LabExamDetail>()
      for (const e of raw.exams) {
        exams.set(e.panelCode, {
          code: e.panelCode,
          name: e.name,
          nameFr: e.nameFr,
          discipline: e.discipline,
          specimen: e.specimen,
          method: e.method,
          format: e.format,
          place: 'clinic',
          loinc: e.loinc,
          conclusion: e.conclusion,
          notes: e.notes || null,
          formOf: e.form ?? null,
          aliases: e.aliases,
          active: true,
          tariff: e.ministry.map((m) => ({ code: m.code, name: m.name, price: m.clinicPrice })),
          findings: e.parameters.map((p) => {
            const ranges = ((p.ranges as Omit<LabRange, 'id'>[] | undefined) ?? []).map((r, i) => ({
              ...r,
              id: `${e.panelCode}/${p.code}/${i}`,
              note: r.note ?? null,
              critLow: r.critLow ?? null,
              critHigh: r.critHigh ?? null,
              absLow: r.absLow ?? null,
              absHigh: r.absHigh ?? null,
            }))
            return {
              id: `${e.panelCode}/${p.code}`,
              code: p.code,
              name: p.name,
              nameFr: (p.nameFr as string) ?? null,
              loinc: (p.loinc as string) ?? null,
              scale: p.scale,
              unit: p.scale === 'QN' ? ((p.unit as string) ?? '') : null,
              altUnit: p.altFactor ? ((p.altUnit as string) ?? null) : null,
              altFactor: (p.altFactor as number) ?? null,
              // 0232: mg/dL with mmol/L or µmol/L beside it is reported in that unit
              reportAlt:
                !!p.altFactor &&
                p.unit === 'mg/dL' &&
                (p.altUnit === 'mmol/L' || p.altUnit === 'µmol/L'),
              decimals: p.scale === 'QN' ? ((p.decimals as number) ?? 2) : null,
              options: (p.options as string[]) ?? null,
              normalOptions: (p.normalOptions as string[]) ?? null,
              informational: p.informational === true,
              hint: (p.hint as string) ?? null,
              rangeNote: (p.rangeNote as string) ?? null,
              source: (p.source as string) ?? null,
              confidence: (p.confidence as LabFinding['confidence']) ?? null,
              colors: (p.colors as LabFinding['colors']) ?? null,
              ranges,
            }
          }),
          changes: [],
        })
      }
      const cat: LabCatalogue = {
        mayEdit: true,
        exams: [],
        profiles: raw.profiles,
        units: { choice: 0, alt: 0 },
      }
      const state = { exams, cat }
      refreshSample(state, raw.exams)
      return state
    }))
/** The exams of the sample catalogue (the result form of the sample app is made from them). */
export const sampleLabExams = () => loadSample().then((s) => s.exams)

/** The list rebuilt from the exams (after a change). */
function refreshSample(
  s: { exams: Map<string, LabExamDetail>; cat: LabCatalogue },
  raw?: RawExam[],
) {
  const hay = new Map(s.cat.exams.map((e) => [e.code, e.hay]))
  s.cat.exams = [...s.exams.values()].map((e) => ({
    code: e.code,
    name: e.name,
    nameFr: e.nameFr,
    discipline: e.discipline,
    format: e.format,
    place: e.place,
    active: e.active,
    hay:
      hay.get(e.code) ??
      labFold(
        [
          e.code,
          e.name,
          e.nameFr ?? '',
          ...e.aliases,
          ...e.tariff.flatMap((t) => [t.code, t.name]),
          ...e.findings.flatMap((f) => [f.name, f.nameFr ?? '']),
        ].join(' '),
      ),
    findings: e.findings.length,
    toCheck: e.findings.some((f) => f.scale === 'QN' && f.confidence !== 'high'),
    price: Math.min(...e.tariff.filter((t) => t.price).map((t) => t.price!), Infinity),
  }))
  for (const e of s.cat.exams) if (!Number.isFinite(e.price)) e.price = null
  const two = [...s.exams.values()].flatMap((e) => e.findings).filter((f) => f.altUnit)
  s.cat.units = { choice: two.length, alt: two.filter((f) => f.reportAlt).length }
  void raw
}
const note = (e: LabExamDetail, finding: string | null, what: string) =>
  e.changes.unshift({
    at: new Date().toISOString(),
    by: 'You',
    finding,
    what,
    before: null,
    after: null,
  })

// ---------------------------------------------------------------- reading
const toDetail = (data: unknown): LabExamDetail | null => {
  if (!data || typeof data !== 'object') return null
  const d = data as LabExamDetail
  const n = (v: unknown) => (v == null ? null : Number(v))
  return {
    ...d,
    aliases: d.aliases ?? [],
    tariff: d.tariff ?? [],
    changes: d.changes ?? [],
    findings: (d.findings ?? []).map((f) => ({
      ...f,
      altFactor: n(f.altFactor),
      ranges: (f.ranges ?? []).map((r) => ({
        ...r,
        low: n(r.low),
        high: n(r.high),
        critLow: n(r.critLow),
        critHigh: n(r.critHigh),
        absLow: n(r.absLow),
        absHigh: n(r.absHigh),
      })),
    })),
  }
}

/** The whole list (null: this database has no catalogue yet). */
export function useLabCatalogue(enabled = true) {
  return useQuery({
    queryKey: LIST_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<LabCatalogue | null> => {
      if (!supabase) return { ...(await loadSample()).cat }
      const { data, error } = await supabase.rpc('lab_catalogue')
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      const d = (data ?? {}) as Partial<LabCatalogue>
      return {
        mayEdit: d.mayEdit === true,
        exams: d.exams ?? [],
        profiles: d.profiles ?? [],
        units: { choice: Number(d.units?.choice ?? 0), alt: Number(d.units?.alt ?? 0) },
      }
    },
  })
}

/** One exam with its findings, ranges and changes. */
export function useLabExam(code: string | null) {
  return useQuery({
    queryKey: examKey(code ?? ''),
    enabled: !!code,
    queryFn: async (): Promise<LabExamDetail | null> => {
      if (!supabase) return structuredClone((await loadSample()).exams.get(code!) ?? null)
      const { data, error } = await supabase.rpc('lab_exam_detail', { p_code: code })
      if (error) throw apiError(error)
      return toDetail(data)
    },
  })
}

// ---------------------------------------------------------------- changing
export function useLabCatalogueActions() {
  const qc = useQueryClient()
  const done = (e: LabExamDetail | null) => {
    if (e) qc.setQueryData(examKey(e.code), e)
    void qc.invalidateQueries({ queryKey: LIST_KEY, exact: true })
  }
  const inSample = async (code: string, change: (e: LabExamDetail) => void) => {
    const s = await loadSample()
    const e = s.exams.get(code)
    if (!e) throw new Error('This exam is not in the catalogue.')
    change(e)
    refreshSample(s)
    return structuredClone(e)
  }
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase!.rpc(fn, args)
    if (error) throw apiError(error)
    return toDetail(data)
  }

  /** A range added (no id) or changed; values in the finding's main unit. */
  const saveRange = useMutation({
    mutationFn: async (i: {
      exam: string
      finding: LabFinding
      rangeId: string | null
      range: Omit<LabRange, 'id'>
    }) => {
      if (!supabase)
        return inSample(i.exam, (e) => {
          const f = e.findings.find((x) => x.id === i.finding.id)!
          const clash = f.ranges.some(
            (r) =>
              r.id !== i.rangeId &&
              (r.note ?? '') === (i.range.note ?? '') &&
              (r.sex === i.range.sex || r.sex === 'ALL' || i.range.sex === 'ALL') &&
              r.ageMinDays <= (i.range.ageMaxDays ?? Infinity) &&
              i.range.ageMinDays <= (r.ageMaxDays ?? Infinity),
          )
          if (clash) throw new Error('lab_range_overlap')
          if (i.rangeId)
            Object.assign(
              f.ranges.find((r) => r.id === i.rangeId)!,
              i.range,
            )
          else f.ranges.push({ ...i.range, id: `${f.id}/${Date.now()}` })
          note(e, f.code, i.rangeId ? 'range_changed' : 'range_added')
        })
      return call('save_lab_range', { p_finding: i.finding.id, p_range: i.rangeId, p: i.range })
    },
    onSuccess: done,
  })
  const removeRange = useMutation({
    mutationFn: async (i: { exam: string; finding: LabFinding; rangeId: string }) => {
      if (!supabase)
        return inSample(i.exam, (e) => {
          const f = e.findings.find((x) => x.id === i.finding.id)!
          f.ranges = f.ranges.filter((r) => r.id !== i.rangeId)
          note(e, f.code, 'range_removed')
        })
      return call('remove_lab_range', { p_range: i.rangeId })
    },
    onSuccess: done,
  })
  /** The unit a finding is reported in. */
  const setUnit = useMutation({
    mutationFn: async (i: { exam: string; finding: LabFinding; alt: boolean }) => {
      if (!supabase)
        return inSample(i.exam, (e) => {
          e.findings.find((x) => x.id === i.finding.id)!.reportAlt = i.alt
          note(e, i.finding.code, 'unit_changed')
        })
      return call('set_lab_finding', {
        p_finding: i.finding.id,
        p_report_alt: i.alt,
        p_decimals: null,
      })
    },
    onSuccess: done,
  })
  /** Every finding with two units at once: the usual units (false) or the other ones (true). */
  const setAllUnits = useMutation({
    mutationFn: async (alt: boolean): Promise<number> => {
      if (!supabase) {
        const s = await loadSample()
        let n = 0
        for (const e of s.exams.values())
          for (const f of e.findings)
            if (f.altUnit && f.reportAlt !== alt) {
              f.reportAlt = alt
              n++
            }
        refreshSample(s)
        return n
      }
      const { data, error } = await supabase.rpc('set_lab_units', { p_alt: alt })
      if (error) throw apiError(error)
      return Number(data ?? 0)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: LIST_KEY }),
  })
  /** Where the exam is done, and whether the clinic offers it. */
  const setExam = useMutation({
    mutationFn: async (i: { exam: string; place?: 'clinic' | 'referral'; active?: boolean }) => {
      if (!supabase)
        return inSample(i.exam, (e) => {
          if (i.place) e.place = i.place
          if (i.active != null) e.active = i.active
          note(e, null, 'exam_changed')
        })
      return call('set_lab_exam', {
        p_code: i.exam,
        p_place: i.place ?? null,
        p_active: i.active ?? null,
      })
    },
    onSuccess: done,
  })
  return { saveRange, removeRange, setUnit, setAllUnits, setExam }
}
