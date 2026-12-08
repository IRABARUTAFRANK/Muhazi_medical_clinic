import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CATEGORY_IDS,
  PRACTITIONERS,
  STAFF,
  type CategoryId,
  type Practitioner,
  type StaffUser,
  type WeeklyHours,
} from '@mmc/shared'
import { supabase } from '@/lib/supabase'
import { useSession } from '@/store/session'
import { apiError } from './errors'

/**
 * Everyone's own calendar: weekly hours, days off, a note, and who may see them (only me, the
 * staff, or the staff and the public). The people patients are booked with (see isBookable) also
 * keep the length of a booking, their services and languages, and may show it to the public;
 * everyone else keeps a working calendar only (0256). Live: `staff_doctor_calendars`,
 * `my_calendar`, `calendar_people`, `save_calendar`. Sample: the sample practitioners, and one
 * calendar a person kept in memory.
 */

export const VISIBILITIES = ['private', 'staff', 'public'] as const
export type Visibility = (typeof VISIBILITIES)[number]

export interface DoctorCalendar {
  id: string | null
  userId: string | null
  code: string
  name: string
  title: string
  department: string | null
  categories: CategoryId[]
  languages: string
  hours: WeeklyHours
  slotMinutes: number
  daysOff: string[]
  note: string
  visibility: Visibility
  mine: boolean
  workingNow: boolean
  /** my_calendar only: a calendar is saved; the person may keep one. */
  saved?: boolean
  canKeep?: boolean
  /**
   * 0256: patients are booked with this person (doctor, sonographer, nurse, midwife, manager).
   * False: a working calendar only (hours and days off), never public, no booking parts.
   */
  bookable: boolean
  /** The owner's profession in the database (0256). */
  role?: string | null
}

export interface CalendarPerson {
  userId: string
  name: string
  role: string
  staffId: string | null
  visibility: Visibility | null
  saved: boolean
  /** 0256; absent from an older database, where only bookable people were listed. */
  bookable?: boolean
}

/** Patients are booked with these people; everyone else keeps a working calendar only (0256). */
export const isBookable = (user: StaffUser): boolean =>
  user.role === 'doctor' ||
  user.role === 'nurse' ||
  user.role === 'manager' ||
  user.dashboard === 'manager' ||
  user.dbRole === 'sonographer'

export interface CalendarInput {
  userId: string | null
  hours: WeeklyHours
  slotMinutes: number
  visibility: Visibility
  daysOff: string[]
  note: string
  title: string
  categories: CategoryId[]
  languages: string
}

interface CalendarJson {
  id: string | null
  userId: string | null
  code?: string | null
  name: string | null
  title: string | null
  department?: string | null
  categories: string[] | null
  languages: string | null
  hours: WeeklyHours | null
  slotMinutes: number | null
  daysOff: string[] | null
  note: string | null
  visibility: Visibility | null
  mine: boolean
  workingNow?: boolean
  saved?: boolean
  canKeep?: boolean
  bookable?: boolean
  role?: string | null
}

const isCategory = (v: string): v is CategoryId => (CATEGORY_IDS as readonly string[]).includes(v)

const fromJson = (j: CalendarJson): DoctorCalendar => ({
  id: j.id,
  userId: j.userId,
  code: j.code ?? j.id ?? j.userId ?? '',
  name: j.name ?? '',
  title: j.title ?? '',
  department: j.department ?? null,
  categories: (j.categories ?? []).filter(isCategory),
  languages: j.languages ?? '',
  hours: j.hours ?? {},
  slotMinutes: j.slotMinutes ?? 30,
  daysOff: j.daysOff ?? [],
  note: j.note ?? '',
  visibility: j.visibility ?? 'staff',
  mine: j.mine,
  workingNow: j.workingNow ?? false,
  saved: j.saved,
  canKeep: j.canKeep,
  // an older database says nothing: only bookable people kept a calendar then
  bookable: j.bookable ?? true,
  role: j.role ?? null,
})

/** The calendar as a practitioner, so the booking helpers (free slots, days off) apply. */
export const asPractitioner = (c: DoctorCalendar): Practitioner => ({
  id: c.id ?? c.code,
  code: c.code,
  name: c.name,
  title: c.title,
  cats: c.categories,
  langs: c.languages,
  hours: c.hours,
  slotMinutes: c.slotMinutes,
  seed: 0,
  daysOff: c.daysOff,
  note: c.note,
})

// ---------------------------------------------------------------- sample mode
const sampleCalendars: DoctorCalendar[] = PRACTITIONERS.map((p, i) => ({
  id: p.id,
  userId: null,
  code: p.code,
  name: p.name,
  title: p.title,
  department: null,
  categories: [...p.cats],
  languages: p.langs,
  hours: p.hours,
  slotMinutes: p.slotMinutes,
  daysOff: [],
  note: '',
  visibility: i % 3 === 2 ? 'staff' : 'public',
  mine: false,
  workingNow: false,
  bookable: true,
}))
/** The calendars saved in sample mode, by person. */
const sampleSaved = new Map<string, DoctorCalendar>()
const sampleMe = (): StaffUser | null => useSession.getState().user
const sampleRole = (u: StaffUser): string => u.dbRole ?? u.role
/** One sample person's calendar: the saved one, or an empty one of their kind. */
function sampleOf(userId: string | null): DoctorCalendar {
  const me = sampleMe()
  const who = (userId ? STAFF.find((s) => s.id === userId) : null) ?? me
  const kept = who ? sampleSaved.get(who.id) : undefined
  const bookable = who ? isBookable(who) : true
  return {
    id: null,
    userId: who?.id ?? null,
    code: who?.id ?? 'me',
    name: who?.name ?? '',
    title: '',
    department: null,
    categories: bookable ? ['consultation'] : [],
    languages: bookable ? 'KIN · EN' : '',
    hours: {},
    slotMinutes: 30,
    daysOff: [],
    note: '',
    visibility: 'staff',
    workingNow: false,
    saved: false,
    canKeep: true,
    ...kept,
    mine: !!who && who.id === me?.id,
    bookable,
    role: who ? sampleRole(who) : null,
  }
}

// ---------------------------------------------------------------- queries
const KEY = ['calendars'] as const

/** Calendars the staff may see (shared with the staff or the public, and one's own). */
export function useStaffCalendars() {
  return useQuery({
    queryKey: [...KEY, 'staff'],
    queryFn: async (): Promise<DoctorCalendar[]> => {
      if (!supabase)
        return [
          ...sampleCalendars,
          ...[...sampleSaved.keys()]
            .map((id) => sampleOf(id))
            .filter((c) => c.mine || c.visibility !== 'private'),
        ]
      const { data, error } = await supabase.rpc('staff_doctor_calendars')
      if (error) throw apiError(error)
      return ((data ?? []) as CalendarJson[]).map(fromJson)
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
}

/** One person's calendar (default: mine), with a skeleton when none is saved yet. */
export function useMyCalendar(userId: string | null) {
  return useQuery({
    queryKey: [...KEY, 'one', userId ?? 'me'],
    queryFn: async (): Promise<DoctorCalendar> => {
      if (!supabase) return sampleOf(userId)
      const { data, error } = await supabase.rpc('my_calendar', { p_user: userId })
      if (error) throw apiError(error)
      return fromJson(data as CalendarJson)
    },
  })
}

/** Manager: everyone who keeps a calendar, the whole staff since 0256 (the manager first). */
export function useCalendarPeople(enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, 'people'],
    enabled,
    queryFn: async (): Promise<CalendarPerson[]> => {
      if (!supabase) {
        const me = sampleMe()
        return [...STAFF]
          .sort((a, b) => Number(b.id === me?.id) - Number(a.id === me?.id))
          .map((s) => {
            const kept = sampleSaved.get(s.id)
            return {
              userId: s.id,
              name: s.name,
              role: sampleRole(s),
              staffId: s.staffId ?? null,
              visibility: kept?.visibility ?? null,
              saved: !!kept,
              bookable: isBookable(s),
            }
          })
      }
      const { data, error } = await supabase.rpc('calendar_people')
      if (error) throw apiError(error)
      return (data ?? []) as CalendarPerson[]
    },
  })
}

export function useSaveCalendar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: CalendarInput) => {
      if (!supabase) {
        const who = input.userId ?? sampleMe()?.id
        if (who)
          sampleSaved.set(who, { ...sampleOf(who), ...input, userId: who, saved: true, id: who })
        return
      }
      const { error } = await supabase.rpc('save_calendar', {
        p_user: input.userId,
        p_hours: input.hours,
        p_slot_minutes: input.slotMinutes,
        p_visibility: input.visibility,
        p_days_off: input.daysOff,
        p_note: input.note,
        p_title: input.title,
        p_categories: input.categories,
        p_languages: input.languages,
      })
      if (error) throw apiError(error)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY })
      void qc.invalidateQueries({ queryKey: ['public', 'practitioners'] })
    },
  })
}
