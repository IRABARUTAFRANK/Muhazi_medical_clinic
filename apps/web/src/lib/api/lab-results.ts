/**
 * 0224: laboratory results made from the catalogue (lab_result_form, record_lab_result,
 * lab_result_detail, set_lab_service_exam, set_lab_finding_colors).
 * Sample mode: the form is made from the research file (the exam found by the name of the test),
 * the values are judged in the browser and the result kept in memory. A database before 0224:
 * the form is `null` and the laboratory writes the result as text, as before.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  labFold,
  shownUnit,
  withUnit,
  type LabColors,
  type LabExamDetail,
  type UnitChoice,
} from '@/lib/lab-catalogue'
import {
  decimalsOf,
  isCritical,
  isOutside,
  judge,
  savedRangeOf,
  type LabFormFinding,
  type LabResultDetail,
  type SavedFinding,
} from '@/lib/lab-result'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'
import { sampleLabExams } from './lab-catalogue'

/** What the laboratory fills for an ordered test. */
export interface LabResultForm {
  serviceId: string | null
  test: string
  sex: 'M' | 'F' | null
  ageDays: number | null
  /** null: the laboratory first says which exam of the catalogue this test is. */
  exam: { code: string; name: string; nameFr: string | null; specimen: string | null } | null
  suggestions: { code: string; name: string; nameFr: string | null }[]
  findings: LabFormFinding[]
  /** What was saved before (a result not yet verified, or the verified one being corrected). */
  saved: LabResultDetail | null
  verified: boolean
}
export interface LabValueInput {
  code: string
  value: string
  note?: string | null
  /** 0232: the unit the value is typed in, for a finding with two (else the catalogue's). */
  unit?: UnitChoice
}

const formKey = (id: string) => ['lab', 'result-form', id] as const
export const labResultDetailKey = (id: string) => detailKey(id)
const detailKey = (id: string) => ['lab', 'result-detail', id] as const

// ---------------------------------------------------------------- sample mode
const sampleLinks = new Map<string, string>()
const sampleResults = new Map<string, LabResultDetail>()
const sampleSubject = new Map<
  string,
  { test: string; sex: 'M' | 'F' | null; ageDays: number | null }
>()

async function sampleExamFor(test: string): Promise<LabExamDetail | null> {
  const exams = await sampleLabExams()
  const linked = sampleLinks.get(labFold(test))
  if (linked) return exams.get(linked) ?? null
  const name = labFold(test)
  for (const e of exams.values())
    if (
      labFold(e.name) === name ||
      labFold(e.nameFr ?? '') === name ||
      e.aliases.some((a) => labFold(a) === name)
    )
      return e
  return null
}
async function sampleForm(
  id: string,
  subject: { test: string; sex: 'M' | 'F' | null; ageDays: number | null },
): Promise<LabResultForm> {
  sampleSubject.set(id, subject)
  const e = await sampleExamFor(subject.test)
  if (!e) {
    const words = labFold(subject.test)
      .split(' ')
      .filter((w) => w.length >= 3)
    const exams = [...(await sampleLabExams()).values()]
    const hay = (x: LabExamDetail) =>
      labFold([x.code, x.name, x.nameFr ?? '', ...x.aliases].join(' '))
    return {
      serviceId: null,
      ...subject,
      exam: null,
      suggestions: exams
        .map((x) => ({ x, n: words.filter((w) => hay(x).includes(w)).length }))
        .filter((s) => s.n > 0)
        .sort((a, b) => b.n - a.n)
        .slice(0, 8)
        .map(({ x }) => ({ code: x.code, name: x.name, nameFr: x.nameFr })),
      findings: [],
      saved: null,
      verified: false,
    }
  }
  return {
    serviceId: null,
    ...subject,
    exam: { code: e.code, name: e.name, nameFr: e.nameFr, specimen: e.specimen },
    suggestions: [],
    findings: structuredClone(e.findings),
    saved: sampleResults.get(id) ?? null,
    verified: false,
  }
}

/**
 * The saved result made in the browser from the values typed (sample mode, and the preview of
 * what the database will keep). Throws the name of the first value that cannot be kept.
 */
export function detailOf(
  form: LabResultForm,
  values: LabValueInput[],
  comment: string | null,
): LabResultDetail {
  const findings: SavedFinding[] = []
  for (const base of form.findings) {
    const v = values.find((x) => x.code === base.code)
    if (!v || !v.value.trim()) continue
    // the unit chosen for this value: its normal values and its unit follow
    const f = withUnit(base, v.unit)
    const j = judge(f, form.sex, form.ageDays, v.value, v.note)
    if (!j) continue
    if (!j.ok) throw new Error(`${j.problem}:${f.name}`)
    const option =
      f.scale === 'ORD' || f.scale === 'NOM'
        ? (f.options ?? []).find((o) => o.toLowerCase() === v.value.trim().toLowerCase())!
        : null
    findings.push({
      code: f.code,
      name: f.name,
      nameFr: f.nameFr,
      scale: f.scale,
      raw: option ?? v.value.trim().replace(',', '.'),
      cmp: null,
      value: j.shown,
      main: null,
      unit: f.scale === 'QN' ? shownUnit(f) : null,
      decimals: f.scale === 'QN' ? decimalsOf(f) : null,
      flag: j.flag,
      range: j.range ? savedRangeOf(f, j.range) : null,
      options: f.options,
      normalOptions: f.normalOptions,
      colors: f.colors ?? null,
      color: j.color,
    })
  }
  return {
    exam: form.exam?.code ?? '',
    examName: form.exam?.name ?? form.test,
    examNameFr: form.exam?.nameFr ?? null,
    specimen: form.exam?.specimen ?? null,
    sex: form.sex,
    ageDays: form.ageDays,
    comment,
    summary: {
      total: findings.length,
      abnormal: findings.filter((f) => isOutside(f.flag)).length,
      critical: findings.filter((f) => isCritical(f.flag)).length,
    },
    findings,
    amended: [],
  }
}
/** The same result in words, as the database writes it for the screens that show text. */
export function wordsOf(d: LabResultDetail): { findings: string; impression: string } {
  const word = (f: SavedFinding) =>
    f.flag === 'L'
      ? 'low'
      : f.flag === 'H'
        ? 'high'
        : f.flag === 'LL'
          ? 'CRITICAL LOW'
          : f.flag === 'HH'
            ? 'CRITICAL HIGH'
            : f.flag === 'A'
              ? 'abnormal'
              : null
  const findings = d.findings
    .map(
      (f) => `${f.name}: ${f.raw}${f.unit ? ` ${f.unit}` : ''}${word(f) ? `  [${word(f)}]` : ''}`,
    )
    .join('\n')
  const critical = d.findings.filter((f) => isCritical(f.flag))
  const outside = d.findings.filter((f) => isOutside(f.flag) && !isCritical(f.flag))
  const impression = [
    critical.length
      ? `CRITICAL: ${critical.map((f) => `${f.name} ${f.raw}${f.unit ? ` ${f.unit}` : ''}`).join('; ')}.`
      : '',
    outside.length
      ? `Outside normal: ${outside.map((f) => `${f.name} (${word(f)})`).join(', ')}.`
      : '',
    !critical.length && !outside.length && !d.comment ? 'All values within normal limits.' : '',
    d.comment ?? '',
  ]
    .filter(Boolean)
    .join(' ')
  return { findings, impression }
}

// ---------------------------------------------------------------- reading
const n = (v: unknown) => (v == null ? null : Number(v))
function toForm(data: unknown): LabResultForm | null {
  if (!data || typeof data !== 'object') return null
  const d = data as LabResultForm
  return {
    serviceId: d.serviceId ?? null,
    test: d.test ?? '',
    sex: d.sex ?? null,
    ageDays: n(d.ageDays),
    exam: d.exam ?? null,
    suggestions: d.suggestions ?? [],
    findings: (d.findings ?? []).map((f) => ({
      ...f,
      altFactor: n(f.altFactor),
      loinc: null,
      source: null,
      confidence: null,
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
    saved: toDetail(d.saved),
    verified: d.verified === true,
  }
}
export function toDetail(data: unknown): LabResultDetail | null {
  if (!data || typeof data !== 'object') return null
  const d = data as LabResultDetail
  if (!Array.isArray(d.findings)) return null
  return {
    ...d,
    ageDays: n(d.ageDays),
    amended: d.amended ?? [],
    summary: d.summary ?? { total: d.findings.length, abnormal: 0, critical: 0 },
    findings: d.findings.map((f) => ({
      ...f,
      value: n(f.value),
      main: n(f.main),
      range: f.range
        ? {
            ...f.range,
            low: n(f.range.low),
            high: n(f.range.high),
            critLow: n(f.range.critLow),
            critHigh: n(f.range.critHigh),
          }
        : null,
    })),
  }
}

/**
 * The form of an ordered test. `subject` is what the sample app knows of the test (its name,
 * the patient's sex and age). `null`: this database makes no forms yet.
 */
export function useLabResultForm(
  id: string,
  subject: { test: string; sex: 'M' | 'F' | null; ageDays: number | null },
  enabled: boolean,
) {
  return useQuery({
    queryKey: formKey(id),
    enabled,
    queryFn: async (): Promise<LabResultForm | null> => {
      if (!supabase) return sampleForm(id, subject)
      const { data, error } = await supabase.rpc('lab_result_form', { p_request: id })
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return toForm(data)
    },
  })
}

/** Reads the saved result of a test (also outside a screen: the report of a result, 0244). */
export const labResultDetailOptions = (id: string) => ({
  queryKey: detailKey(id),
  staleTime: 60_000,
  queryFn: async (): Promise<LabResultDetail | null> => {
    if (!supabase) return sampleResults.get(id) ?? null
    const { data, error } = await supabase.rpc('lab_result_detail', { p_request: id })
    if (error) {
      if (isMissingFunction(error)) return null
      throw apiError(error)
    }
    return toDetail(data)
  },
})

/** The saved result of a test for the screens (null: it was written as text, or none yet). */
export function useLabResultDetail(id: string | null | undefined, enabled = true) {
  return useQuery({ ...labResultDetailOptions(id ?? ''), enabled: enabled && !!id })
}

// ---------------------------------------------------------------- saving
export function useLabResultActions() {
  const qc = useQueryClient()
  /** The values saved; the database judges them and answers the result as kept. */
  const record = useMutation({
    mutationFn: async (i: {
      id: string
      form: LabResultForm
      values: LabValueInput[]
      comment: string
      verify: boolean
      reason?: string
    }): Promise<LabResultDetail> => {
      if (!supabase) {
        const d = detailOf(i.form, i.values, i.comment.trim() || null)
        if (d.findings.length === 0) throw new Error('Give at least one value of the result.')
        sampleResults.set(i.id, d)
        return d
      }
      const { data, error } = await supabase.rpc('record_lab_result', {
        p_request: i.id,
        p_values: i.values,
        p_comment: i.comment.trim() || null,
        p_verify: i.verify,
        p_reason: i.reason?.trim() || null,
      })
      if (error) throw apiError(error)
      return toDetail(data)!
    },
    onSuccess: (d, i) => {
      qc.setQueryData(detailKey(i.id), d)
      void qc.invalidateQueries({ queryKey: formKey(i.id) })
      void qc.invalidateQueries({ queryKey: ['lab'] })
      void qc.invalidateQueries({ queryKey: ['visit'] })
      void qc.invalidateQueries({ queryKey: ['access'] })
      void qc.invalidateQueries({ queryKey: ['routing'] })
    },
  })
  /** The laboratory says which exam of the catalogue a clinic test is. */
  const setExam = useMutation({
    mutationFn: async (i: { id: string; serviceId: string | null; test: string; exam: string }) => {
      if (!supabase) {
        sampleLinks.set(labFold(i.test), i.exam)
        return
      }
      const { error } = await supabase.rpc('set_lab_service_exam', {
        p_service: i.serviceId,
        p_exam: i.exam,
      })
      if (error) throw apiError(error)
    },
    onSuccess: (_d, i) => {
      void qc.invalidateQueries({ queryKey: formKey(i.id) })
      void qc.invalidateQueries({ queryKey: LINKS_KEY })
    },
  })
  return { record, setExam }
}

// ---------------------------------------------------------------- the clinic's tests and their exams
/** A laboratory test of the clinic, the exam whose form it opens, and how that was found. */
export interface LabLink {
  id: string
  code: string | null
  name: string
  /** The Ministry code the test carries (it came from the tariff). */
  tariffCode: string | null
  /** chosen by the laboratory · by the test's Ministry code · by an insurer's list · by its name. */
  how: 'chosen' | 'code' | 'list' | 'name' | null
  exam: string | null
  examName: string | null
  findings: number
}
const LINKS_KEY = ['lab', 'links'] as const
const SAMPLE_TESTS = [
  'Full blood count',
  'Malaria RDT',
  'Urinalysis',
  'Stool examination',
  'Widal test',
  'Haemoglobin A1c',
  'Blood thin smear',
  'Bilan de la maison',
]

/** Every laboratory test of the clinic with its exam (null: this database has no links yet). */
export function useLabLinks(enabled = true) {
  return useQuery({
    queryKey: LINKS_KEY,
    enabled,
    queryFn: async (): Promise<LabLink[] | null> => {
      if (!supabase) {
        const out: LabLink[] = []
        for (const name of SAMPLE_TESTS) {
          const e = await sampleExamFor(name)
          out.push({
            id: name,
            code: null,
            name,
            tariffCode: null,
            how: e ? (sampleLinks.has(labFold(name)) ? 'chosen' : 'name') : null,
            exam: e?.code ?? null,
            examName: e?.name ?? null,
            findings: e?.findings.length ?? 0,
          })
        }
        return out.sort(
          (a, b) => Number(!!a.exam) - Number(!!b.exam) || a.name.localeCompare(b.name),
        )
      }
      const { data, error } = await supabase.rpc('lab_links')
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return ((data ?? []) as LabLink[]).map((l) => ({ ...l, findings: Number(l.findings ?? 0) }))
    },
  })
}
/** The laboratory chooses the exam of a test ('' takes the choice back). */
export function useSetLabLink() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: { link: LabLink; exam: string }) => {
      if (!supabase) {
        if (i.exam) sampleLinks.set(labFold(i.link.name), i.exam)
        else sampleLinks.delete(labFold(i.link.name))
        return
      }
      const { error } = await supabase.rpc('set_lab_service_exam', {
        p_service: i.link.id,
        p_exam: i.exam,
      })
      if (error) throw apiError(error)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: LINKS_KEY })
      void qc.invalidateQueries({ queryKey: ['lab', 'result-form'] })
    },
  })
}

/** The colours of a finding read by colour, set by the laboratory to its own strips. */
export function useLabColours() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: { exam: string; findingId: string; colors: LabColors | null }) => {
      if (!supabase) {
        const e = (await sampleLabExams()).get(i.exam)
        const f = e?.findings.find((x) => x.id === i.findingId)
        if (f) f.colors = i.colors
        return e ? structuredClone(e) : null
      }
      const { data, error } = await supabase.rpc('set_lab_finding_colors', {
        p_finding: i.findingId,
        p_colors: i.colors ?? {},
      })
      if (error) throw apiError(error)
      return data as LabExamDetail | null
    },
    onSuccess: (_e, i) => qc.invalidateQueries({ queryKey: ['lab-catalogue', 'exam', i.exam] }),
  })
}
