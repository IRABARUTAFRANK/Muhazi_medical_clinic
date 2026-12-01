/**
 * 0217: the lines a person keeps as favourites in a picker (a medicine, a test, a treatment or
 * medical act; 0220: a diagnosis code, ICD-10 or ICD-11), so the ones they use every day are one
 * click away under the list. Theirs
 * alone, kept with their account (my_favorites / set_favorite) so they follow them to any
 * computer. Sample mode, and a database that does not have 0217 yet: kept in this browser.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useSession } from '@/store/session'
import { apiError, isMissingFunction } from './errors'

export const FAVORITE_LISTS = ['medicine', 'test', 'treatment', 'icd10', 'icd11'] as const
export type FavoriteList = (typeof FAVORITE_LISTS)[number]
export type Favorites = Record<FavoriteList, string[]>

/** The most a list keeps (the database refuses the next one). */
export const FAVORITES_MAX = 40

const clean = (x: unknown): Favorites => {
  const j = (x && typeof x === 'object' ? x : {}) as Partial<Record<FavoriteList, unknown>>
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length > 0) : []
  return Object.fromEntries(FAVORITE_LISTS.map((l) => [l, list(j[l])])) as Favorites
}
const EMPTY: Favorites = clean(null)

// ---------------------------------------------------------------- this browser (sample mode)
const localKey = (userId: string) => `mmc.favorites.${userId}`
function readLocal(userId: string): Favorites {
  try {
    return clean(JSON.parse(window.localStorage.getItem(localKey(userId)) ?? '{}'))
  } catch {
    return { ...EMPTY }
  }
}
function writeLocal(userId: string, f: Favorites) {
  try {
    window.localStorage.setItem(localKey(userId), JSON.stringify(f))
  } catch {
    // no storage (a private window): the favourites of this tab only
  }
}

/** One list with a line added (at the end) or removed. */
export function toggled(values: readonly string[], value: string, on: boolean): string[] {
  const rest = values.filter((v) => v !== value)
  return on ? [...rest, value] : rest
}

/** True once the database said it has no favourites yet (before its 0217 update). */
let localOnly = !supabase

async function fetchFavorites(userId: string): Promise<Favorites> {
  if (localOnly || !supabase) return readLocal(userId)
  const { data, error } = await supabase.rpc('my_favorites')
  if (error) {
    if (isMissingFunction(error)) {
      localOnly = true
      return readLocal(userId)
    }
    throw apiError(error)
  }
  return clean(data)
}

const keyOf = (userId: string) => ['favorites', userId] as const

/**
 * The signed-in person's favourites of one list: the values in the order added, whether a value
 * is one, and the switch that adds or removes it (shown at once, put back if the save fails).
 */
export function useFavorites(list: FavoriteList | undefined) {
  const userId = useSession((s) => s.user?.id ?? '')
  const qc = useQueryClient()
  const { data } = useQuery({
    queryKey: keyOf(userId),
    enabled: !!list && !!userId,
    staleTime: 5 * 60_000,
    queryFn: () => fetchFavorites(userId),
  })
  const set = useMutation({
    mutationFn: async (i: { list: FavoriteList; value: string; on: boolean }) => {
      if (localOnly || !supabase) {
        const now = readLocal(userId)
        const next = { ...now, [i.list]: toggled(now[i.list], i.value, i.on) }
        writeLocal(userId, next)
        return next
      }
      const { data: out, error } = await supabase.rpc('set_favorite', {
        p_list: i.list,
        p_value: i.value,
        p_on: i.on,
      })
      if (error) throw apiError(error)
      return clean(out)
    },
    onMutate: async (i) => {
      await qc.cancelQueries({ queryKey: keyOf(userId) })
      const before = qc.getQueryData<Favorites>(keyOf(userId))
      const now = before ?? { ...EMPTY }
      qc.setQueryData<Favorites>(keyOf(userId), {
        ...now,
        [i.list]: toggled(now[i.list], i.value, i.on),
      })
      return { before }
    },
    onError: (_e, _i, ctx) => {
      if (ctx?.before) qc.setQueryData(keyOf(userId), ctx.before)
      else void qc.invalidateQueries({ queryKey: keyOf(userId) })
    },
    onSuccess: (out) => qc.setQueryData(keyOf(userId), out),
  })
  const values = list ? (data?.[list] ?? []) : []
  return {
    values,
    has: (value: string) => values.includes(value),
    full: values.length >= FAVORITES_MAX,
    toggle: (value: string, on = !values.includes(value)) => {
      if (list && value) set.mutate({ list, value, on })
    },
    error: set.error instanceof Error ? set.error.message : null,
  }
}
