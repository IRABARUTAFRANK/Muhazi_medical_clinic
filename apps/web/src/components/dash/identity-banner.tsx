import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CLINIC_HOURS, formatDate, type StaffUser } from '@mmc/shared'
import { useClinicInfo, useClinicStatus } from '@/lib/api/public'
import { useDayNames } from '@/lib/hooks'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

/*
 * The welcome row, the first thing under the top bar on every dashboard (0249, as the clinic's
 * Figma design draws it): the day and the date as a small teal line, the greeting as the
 * page's large heading, one grey sentence under it, and the desk's main action at the right
 * (under the words on a phone). Who is signed in, as what and where is no longer repeated
 * here: it stands at the bottom left of the sidebar (rail.tsx) and in the person's menu
 * (the "My account" page), as in the design. The clinic's open state follows the date as a small tag
 * with a breathing dot.
 */

export type Position = 'head' | 'assistant' | 'member'

/** The signed-in person's department and position (own profile row; readable by everyone). */
export function usePlacement(user: StaffUser) {
  return useQuery({
    queryKey: ['my-placement', user.id],
    enabled: !!supabase,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase!.rpc('my_placement')
      if (error) throw error
      const d = (data ?? {}) as {
        position?: Position
        department?: string | null
        specialty?: string | null
        departments?: { name: string; position: Position }[]
      }
      return {
        position: (d.position ?? 'member') as Position,
        department: d.department ?? null,
        // every department (an employee may work in several), with the position held there
        departments: d.departments ?? [],
        specialty: d.specialty ?? null,
      }
    },
  })
}

export function IdentityBanner({
  user,
  greeting,
  action,
}: {
  user: StaffUser
  greeting: string
  /** The desk's main action (Register patient, Open the worklist…), at the right of the row. */
  action?: ReactNode
}) {
  const { t } = useTranslation()
  const dayNames = useDayNames()
  const now = new Date()
  const { data: info } = useClinicInfo()
  const { data: status } = useClinicStatus(info?.hours ?? CLINIC_HOURS)

  return (
    <section
      aria-label={t('identity.aria', { name: user.name })}
      className="anim-enter flex flex-none flex-wrap items-end justify-between gap-x-6 gap-y-4 py-1"
    >
      <div className="min-w-[min(260px,100%)] flex-1">
        <p className="text-primary m-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] leading-5 font-bold tracking-[0.1em] uppercase">
          <span>
            {dayNames.long[now.getDay()]} {formatDate(now)}
          </span>
          {status && (
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2 py-px text-[12px] leading-5 font-semibold tracking-normal normal-case',
                status.open ? 'bg-green-bg text-green' : 'bg-red-bg text-red',
              )}
            >
              <span
                // open: the dot breathes (the clinic is live)
                className={cn(
                  'size-1.5 rounded-full',
                  status.open ? 'bg-green-dot text-green-dot anim-pulse-dot' : 'bg-red-dot',
                )}
                aria-hidden="true"
              />
              {t(status.open ? 'dashboard.clinicOpen' : 'dashboard.clinicClosed')}
            </span>
          )}
        </p>
        <h1 className="text-ink m-0 mt-1.5 text-[26px] leading-8 font-bold tracking-[-0.035em] break-words sm:text-[30px] sm:leading-9">
          {greeting}
        </h1>
        <p className="text-ink-3 m-0 mt-1.5 text-[15px] leading-snug">
          {t('dashboard.welcomeSub')}
        </p>
      </div>
      {action && (
        <div className="flex max-w-full flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          {action}
        </div>
      )}
    </section>
  )
}
