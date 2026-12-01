/**
 * 0220: the list of diagnosis codes (ICD-10) the doctors choose from, uploaded like the medicine
 * lists. With no list uploaded the app uses the one that came with it (the Rwanda ICD-10 subset);
 * an upload replaces it for everyone, the earlier uploads are kept, and the manager can go back
 * to the app's own list. ICD-11 has nothing to upload: it is searched at WHO.
 * Live: dx_code_lists, dx_code_list_current, use_dx_code_list, restore_dx_code_list.
 * Sample mode, and a database before 0220: no uploaded list (sample keeps an upload in memory).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'

export interface DxCodeListInfo {
  id: string
  name: string
  rows: number
  uploadedAt: string | null
  uploadedBy: string | null
  status: 'current' | 'past'
}

/** The uploaded list in use: its headings and [code, words, heading index or null] rows. */
export interface UploadedDxCodes {
  name: string
  chapters: string[]
  codes: [string, string, number | null][]
}

export interface DxCodeUpload {
  name: string
  chapters: string[]
  codes: [string, string, number | null][]
}

export const DX_LISTS_KEY = ['dx-code-lists'] as const
export const ICD10_KEY = ['icd10', 'list'] as const

// ---------------------------------------------------------------- sample mode
const sample: { lists: DxCodeListInfo[]; current: UploadedDxCodes | null } = {
  lists: [],
  current: null,
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
function toInfo(x: unknown): DxCodeListInfo {
  const d = (x ?? {}) as Record<string, unknown>
  return {
    id: str(d.id),
    name: str(d.name),
    rows: Number(d.rows ?? 0),
    uploadedAt: str(d.uploadedAt) || null,
    uploadedBy: str(d.uploadedBy) || null,
    status: d.status === 'current' ? 'current' : 'past',
  }
}
const toInfos = (data: unknown) => (Array.isArray(data) ? data.map(toInfo) : [])

/** The uploaded ICD-10 list in use (null: none, the app's own list is used). */
export async function fetchUploadedIcd10(): Promise<UploadedDxCodes | null> {
  if (!supabase) return sample.current
  const { data, error } = await supabase.rpc('dx_code_list_current', { p_system: 'icd10' })
  if (error) {
    // a database before 0220: the app's own list
    if (isMissingFunction(error)) return null
    throw apiError(error)
  }
  const d = data as Record<string, unknown> | null
  if (!d || !Array.isArray(d.codes)) return null
  const chapters = Array.isArray(d.chapters) ? d.chapters.map(str) : []
  const codes: UploadedDxCodes['codes'] = []
  for (const r of d.codes as unknown[]) {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[1] !== 'string') continue
    codes.push([r[0], r[1], typeof r[2] === 'number' ? r[2] : null])
  }
  return codes.length ? { name: str(d.name), chapters, codes } : null
}

/** The uploaded lists (the one in use first), without their codes. */
export function useDxCodeLists() {
  return useQuery({
    queryKey: DX_LISTS_KEY,
    queryFn: async (): Promise<DxCodeListInfo[]> => {
      if (!supabase) return sample.lists
      const { data, error } = await supabase.rpc('dx_code_lists')
      if (error) {
        if (isMissingFunction(error)) return []
        throw apiError(error)
      }
      return toInfos(data)
    },
  })
}

export function useDxCodeListActions() {
  const qc = useQueryClient()
  const done = (lists: DxCodeListInfo[]) => {
    qc.setQueryData(DX_LISTS_KEY, lists)
    void qc.invalidateQueries({ queryKey: ICD10_KEY })
  }
  /** The uploaded list becomes the one in use, for everyone. */
  const use = useMutation({
    mutationFn: async (i: DxCodeUpload): Promise<DxCodeListInfo[]> => {
      if (!supabase) {
        sample.lists = [
          {
            id: `dx-${sample.lists.length + 1}`,
            name: i.name,
            rows: i.codes.length,
            uploadedAt: new Date().toISOString(),
            uploadedBy: 'You',
            status: 'current',
          },
          ...sample.lists.map((l) => ({ ...l, status: 'past' as const })),
        ]
        sample.current = { name: i.name, chapters: i.chapters, codes: i.codes }
        return sample.lists
      }
      const { data, error } = await supabase.rpc('use_dx_code_list', {
        p_system: 'icd10',
        p_name: i.name,
        p_chapters: i.chapters,
        p_codes: i.codes,
      })
      if (error) throw apiError(error)
      return toInfos(data)
    },
    onSuccess: done,
  })
  /** Back to the list that came with the app. */
  const restore = useMutation({
    mutationFn: async (): Promise<DxCodeListInfo[]> => {
      if (!supabase) {
        sample.lists = sample.lists.map((l) => ({ ...l, status: 'past' as const }))
        sample.current = null
        return sample.lists
      }
      const { data, error } = await supabase.rpc('restore_dx_code_list', { p_system: 'icd10' })
      if (error) throw apiError(error)
      return toInfos(data)
    },
    onSuccess: done,
  })
  return { use, restore }
}
