import { useState } from 'react'
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Info, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, isoDate, type StaffUser } from '@mmc/shared'
import { AppointmentDetail } from './appointment-detail'
import { PageBanner } from '@/components/dash/page-banner'
import { sectionTitle } from '@/components/dash/kit-style'
import { Button, buttonVariants } from '@/components/ui/button'
import { Reveal } from '@/components/ui/reveal'
import { StaffLink } from '@/components/staff/staff-link'
import { StaffShell } from '@/components/staff/staff-shell'
import { useDayNames } from '@/lib/hooks'
import { navForUser } from '@/lib/nav'
import { AppointmentsPanel, InquiriesPanel } from '@/pages/home/desk-panels'
import { OverduePanel } from '@/pages/home/overdue-panel'
import { useOverdueNotices, type DayAppointment } from '@/lib/api/desk-ops'
import { NewPatientForm } from '@/components/clinical/new-patient-form'
import type { RegisterRequest } from '@/pages/home/inquiries-panel'
import { NewBookingCard, type BookingPrefill } from '@/pages/home/inquiries-panel'
import { Flash } from '@/components/ui/flash'
import { useCan, useSwitchedOff } from '@/lib/api/permissions'
import { NotAllowedNotice } from '@/components/clinical/perm-gate'

/**
 * Appointments and inquiries (doc §5.2). Reception approves booking requests, then on the day
 * marks each booked patient as arrived: a visit opens and the patient is queued at triage,
 * where the nurse takes the first measurements. No-show and cancel close a booking.
 */
/** Days from today to an ISO day (yyyy-mm-dd), on the local calendar; null when not a day. */
function offsetOf(iso?: string): number | null {
  const [y, m, d] = (iso ?? '').split('-').map(Number)
  if (!y || !m || !d) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86_400_000)
}

export function AppointmentsPage({ user, initialDay }: { user: StaffUser; initialDay?: string }) {
  const { t } = useTranslation()
  const dayNames = useDayNames()
  const [offset, setOffset] = useState(() => offsetOf(initialDay) ?? 0)
  const [selected, setSelected] = useState<string | null>(null)
  // 0210: "Another time" from the late list opens the booking with the form to move it
  const [changeFirst, setChangeFirst] = useState(false)
  const select = (id: string | null) => {
    setChangeFirst(false)
    setSelected(id)
  }
  // "Register the patient now" from a booking request: the new-file form opens on the left.
  const [registering, setRegistering] = useState<RegisterRequest | null>(null)
  // "New booking": a phone caller or a patient at the desk
  const [booking, setBooking] = useState<false | { prefill?: BookingPrefill }>(false)
  const [booked, setBooked] = useState<string | null>(null)
  const day = new Date()
  day.setDate(day.getDate() + offset)
  const pickDay = (iso: string) => {
    const o = offsetOf(iso)
    if (o === null) return
    setOffset(o)
    select(null)
  }
  // booking, cancelling and the arrival follow Who may do what (the manager's switches)
  const can = useCan(user)
  const canAct = can('appointment.approve')
  // 0210 (database 0208): a booking is closed by reception, the manager or its own doctor
  const mayClose = (doctorUserId: string | null | undefined) =>
    canAct ||
    !!user.isManager ||
    user.role === 'manager' ||
    (!!doctorUserId && doctorUserId === user.id)
  // 0241: the manager rejects a request (reception books it)
  const mayReject = canAct || !!user.isManager || user.role === 'manager'
  const rebook = (a: DayAppointment) =>
    a.patientId &&
    setBooking({
      prefill: {
        patientId: a.patientId,
        patientLabel: `${a.fileNumber ?? ''} · ${a.name}`,
        doctorUserId: a.doctorUserId,
        reason: a.reason,
      },
    })
  // 0153: reception is told of the requests and bookings past their time while this page is open
  useOverdueNotices(canAct)
  const switchedOff = useSwitchedOff(user)
  const label =
    offset === 0
      ? t('ops.appts.today')
      : offset === 1
        ? t('ops.appts.tomorrow')
        : offset === -1
          ? t('ops.appts.yesterday')
          : dayNames.long[day.getDay()]

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="appointments">
      <main className="pc:px-8 pc:pb-10 flex min-h-0 flex-1 flex-col gap-5 overflow-auto p-4">
        <PageBanner
          icon={CalendarDays}
          tint="violet"
          title={t('ops.appts.title')}
          lead={t('ops.appts.lead')}
        >
          <div className="border-border bg-card flex items-center gap-1 rounded-md border p-1">
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setOffset((o) => o - 1)}
              aria-label={t('ops.appts.prevDay')}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <span className="min-w-[150px] text-center text-sm font-semibold tabular-nums">
              {label} · {formatDate(day)}
            </span>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setOffset((o) => o + 1)}
              aria-label={t('ops.appts.nextDay')}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
          <label className="border-border bg-card flex min-h-[38px] items-center gap-2 rounded-md border px-3 text-[14px]">
            <span className="sr-only">{t('ops.appts.pickDay')}</span>
            <input
              type="date"
              value={isoDate(day)}
              onChange={(e) => e.target.value && pickDay(e.target.value)}
              className="bg-transparent outline-none"
            />
          </label>
          {offset !== 0 && (
            <Button size="md" variant="tint-grey" onClick={() => setOffset(0)}>
              {t('ops.appts.today')}
            </Button>
          )}
          {canAct && (
            <Button size="md" onClick={() => setBooking({})}>
              <CalendarPlus size={16} aria-hidden="true" />
              {t('ops.booking.open')}
            </Button>
          )}
          <StaffLink
            to="/app/register"
            className={buttonVariants({ variant: 'primary', size: 'md' })}
          >
            <UserPlus size={16} aria-hidden="true" />
            {t('dashboard.registerPatient')}
          </StaffLink>
        </PageBanner>

        {switchedOff('appointment.approve') && (
          <NotAllowedNotice feature="appointment.approve" compact />
        )}

        {/* the manager oversees the bookings; reception books them and the doctor accepts */}
        {!canAct && user.role === 'manager' && (
          <p className="border-border bg-card text-ink-2 border-l-primary m-0 flex items-start gap-2 rounded-md border border-l-[3px] px-3 py-2 text-[14px]">
            <Info size={16} aria-hidden="true" className="text-primary mt-0.5 flex-none" />
            <span>{t('ops.appts.managerOversees')}</span>
          </p>
        )}
        {/* two columns only where the second one is at least as wide as a phone: by the room the
            section really has (the rail and the text size make the window's width a poor guide) */}
        <section className="@container flex flex-col gap-3">
          <div className={sectionTitle}>{t('ops.appts.section')}</div>
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            {registering ? (
              <Reveal focus>
                <NewPatientForm
                  key={registering.initial.surname + registering.initial.phone}
                  initial={registering.initial}
                  fileOnly={{
                    onSaved: (r) => {
                      registering.onSaved(r)
                      setRegistering(null)
                    },
                    onCancel: () => setRegistering(null),
                  }}
                />
              </Reveal>
            ) : (
              <div className="flex min-w-0 flex-col gap-4">
                <AppointmentsPanel
                  key={offset}
                  day={day}
                  canAct={canAct}
                  mayClose={(a) => mayClose(a.doctorUserId)}
                  canArrive={can('visit.start')}
                  onSelect={select}
                  onRebook={rebook}
                />
                {/* 0153: the bookings and requests past their time, answered here */}
                <OverduePanel
                  i={2}
                  canAct={canAct}
                  canArrive={can('visit.start')}
                  mayClose={(a) => mayClose(a.doctorUserId)}
                  mayReject={mayReject}
                  onChangeTime={(id) => {
                    setSelected(id)
                    setChangeFirst(true)
                  }}
                  onSelect={select}
                  onRebook={rebook}
                  onRegister={setRegistering}
                  onBookingClosed={() => setRegistering(null)}
                />
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-4">
              {booked && (
                <Flash key={booked} onClose={() => setBooked(null)}>
                  {booked}
                </Flash>
              )}
              {booking && canAct && (
                <Reveal focus>
                  <NewBookingCard
                    key={booking.prefill?.patientId ?? 'new'}
                    prefill={booking.prefill}
                    onDone={(msg) => {
                      setBooked(msg)
                      setBooking(false)
                    }}
                    onCancel={() => setBooking(false)}
                    onRegister={setRegistering}
                  />
                </Reveal>
              )}
              <InquiriesPanel
                canAct={canAct}
                mayReject={mayReject}
                onRegister={setRegistering}
                onBookingClosed={() => setRegistering(null)}
              />
            </div>
          </div>
          <p className="text-ink-3 m-0 text-xs">{t('ops.appts.flow')}</p>
        </section>
        {/* one booking opens beside the list (rose: bookings); Back / Escape returns to it */}
        <AppointmentDetail
          id={selected}
          onClose={() => select(null)}
          mayClose={mayClose}
          changeFirst={changeFirst}
        />
      </main>
    </StaffShell>
  )
}
