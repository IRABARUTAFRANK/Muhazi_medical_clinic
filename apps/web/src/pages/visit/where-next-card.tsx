import { useState } from 'react'
import { ArrowRightLeft, CalendarPlus, CornerDownLeft, Send, Wallet } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  EMPTY_INSIDE,
  InsideTransferFields,
  TREATING_SERVICES,
  type InsidePicks,
} from '@/components/clinical/inside-transfer'
import { WhoPicker } from '@/components/clinical/send-patient-card'
import { SECTION_ICON } from '@/components/clinical/service-icons'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { useBillingActions } from '@/lib/api/billing'
import { ApiError } from '@/lib/api/errors'
import { useInsideTransferActions, type InsideDetails } from '@/lib/api/inside-transfers'
import { useRefer, useVisitRouting } from '@/lib/api/referrals'
import {
  SECTIONS,
  SERVICE_DESK,
  sectionName,
  useServiceStaff,
  type SectionId,
} from '@/lib/api/services'
import type { Station } from '@/lib/api/visits'
import { cn } from '@/lib/utils'
import { useConfirm } from '@/lib/confirm'

/**
 * "Where next" on the visit screen. Back to the colleague who referred the patient (one click),
 * the cashier, or a section: what the patient needs next (consultation, nursing, dental, the
 * lab…). Sent to the section, the first one free among the people who work in it takes the
 * patient, doctor or nurse alike (their department or calendar says where they work, not their
 * role); or one person of it, seeing who works now and how many patients each already has.
 * With the reason and, if wanted, "send the patient back to me afterwards".
 *
 * 0259 · Towards a service that treats, who treats the patient may tick "Write an internal
 * transfer form": the Ministry's form (why, the condition before the transfer, a disability, the
 * diagnosis, the treatments going on) is kept with its number and the patient is sent on as usual.
 */
export function WhereNextCard({
  encounterId,
  myStation,
  isReception,
  closed = false,
  patientName,
  insideForm,
  onBook,
  onDone,
  onError,
}: {
  /**
   * 0259: given when the person may write an internal transfer form (who treats, on a database
   * that knows it): what the visit already knows, to start the form.
   */
  insideForm?: {
    prefill: Partial<InsideDetails>
    /** 0260: the visit's confirmed diagnoses, as ticks under the form's diagnosis. */
    confirmed?: readonly string[]
    /** 0277: the possible diagnoses and the treatments of the visit, as ticks under their boxes. */
    picks?: InsidePicks
    patient: { patientId: string; name: string; fileNumber: string }
  }
  /** 0125: open "Book a follow-up" (the patient's next appointment), when the person may book. */
  onBook?: () => void
  encounterId: string
  /** For the question asked before the patient is sent on. */
  patientName?: string
  myStation: Station
  isReception: boolean
  /** Finished visit: nothing left to send on. */
  closed?: boolean
  onDone: (message: string) => void
  onError: (message: string | null) => void
}) {
  const { t, i18n } = useTranslation()
  const actions = useBillingActions(encounterId)
  const refer = useRefer(encounterId)
  const inside = useInsideTransferActions(encounterId)
  const [withForm, setWithForm] = useState(false)
  const [details, setDetails] = useState<InsideDetails>(EMPTY_INSIDE)
  const { data: routing = [] } = useVisitRouting(encounterId)
  const [section, setSection] = useState<SectionId | null>(null)
  const [person, setPerson] = useState('') // '' = anyone in the section
  const [note, setNote] = useState('')
  const [comeBack, setComeBack] = useState(false)
  const { data: staff, isLoading } = useServiceStaff(section)
  const sending = actions.finishStation.isPending || refer.isPending || inside.write.isPending
  const deskName = (s: Station) => t(`register.stations.${s}`)
  const describe = (e: unknown) => (e instanceof Error ? e.message : String(e))
  // The referral that brought the patient to this desk, if any.
  const here = routing.find((r) => r.station === myStation)
  const confirm = useConfirm()
  const patient = patientName || t('confirm.visit.thisPatient')

  const toCashier = async () => {
    onError(null)
    if (
      !(await confirm({
        title: t('confirm.visit.toCashier', { name: patient }),
        body: t('confirm.visit.toCashierBody'),
        confirmLabel: t('confirm.visit.sendYes'),
      }))
    )
      return
    try {
      await actions.finishStation.mutateAsync({ station: myStation, next: 'cashier' })
      onDone(t('visit.sent', { station: deskName('cashier') }))
    } catch (e) {
      onError(describe(e))
    }
  }

  const doRefer = async (i: {
    to: Station
    toUser: string | null
    service?: string | null
    note: string
    comeBack: boolean
    message: string
    /** The question asked first. */
    ask: { title: string; body: string; yes: string }
  }) => {
    onError(null)
    if (!(await confirm({ title: i.ask.title, body: i.ask.body, confirmLabel: i.ask.yes }))) return
    try {
      await refer.mutateAsync({
        from: myStation,
        to: i.to,
        toUser: i.toUser,
        service: i.service,
        note: i.note,
        comeBack: i.comeBack,
      })
      setSection(null)
      setPerson('')
      setNote('')
      onDone(i.message)
    } catch (e) {
      onError(describe(e))
    }
  }

  if (closed) return null
  const chosen = staff?.staff.find((p) => p.id === person)
  const name = section ? sectionName(section, t) : ''
  // 0259: the form goes with a patient passed to a service that treats
  const formOffered = !!insideForm && !!section && TREATING_SERVICES.includes(section)
  const formOn = formOffered && withForm

  const doTransfer = async () => {
    if (!section || section === 'triage' || !insideForm) return
    onError(null)
    if (details.reason.trim().length < 3) return onError(t('insideTransfer.err.inside_reason'))
    const to = chosen ? `${chosen.name} (${name})` : name
    if (
      !(await confirm({
        title: t('confirm.visit.refer', { name: patient, to }),
        body: t(
          !isReception && comeBack ? 'confirm.visit.referBackBody' : 'confirm.visit.referBody',
        ),
        confirmLabel: t('confirm.visit.sendYes'),
      }))
    )
      return
    try {
      const x = await inside.write.mutateAsync({
        from: myStation,
        to: SERVICE_DESK[section],
        toUser: person || null,
        service: section,
        comeBack: !isReception && comeBack,
        details,
        sample: {
          ...insideForm.patient,
          patient: insideForm.patient.name,
          toUserName: chosen?.name,
        },
      })
      setSection(null)
      setPerson('')
      setNote('')
      setWithForm(false)
      setDetails(EMPTY_INSIDE)
      onDone(t('insideTransfer.done', { name: patient, to, number: x.number }))
    } catch (e) {
      const hint = e instanceof ApiError ? e.hint : null
      onError(
        hint && i18n.exists(`insideTransfer.err.${hint}`)
          ? t(`insideTransfer.err.${hint}`)
          : describe(e),
      )
    }
  }

  return (
    <Card className="anim-enter">
      <CardHeader>
        <span className="inline-flex items-center gap-2">
          <Send size={16} aria-hidden="true" />
          {t('visit.next.title')}
        </span>
      </CardHeader>
      <CardBody className="gap-3">
        {/* Referred here: who sent the patient, why, and the way back */}
        {here?.referredName && (
          <div className="border-violet/30 bg-violet-bg/60 flex flex-col gap-2 rounded-md border px-3 py-2.5">
            <span className="inline-flex items-center gap-2 text-[14px] font-semibold">
              <ArrowRightLeft size={16} aria-hidden="true" className="text-violet" />
              {t('refer.cameFrom', { name: here.referredName })}
            </span>
            {here.note && <span className="text-ink-2 text-[14px]">“{here.note}”</span>}
            {here.returnStation && here.returnTo && (
              <Button
                variant="success"
                disabled={sending}
                className="self-start"
                onClick={() =>
                  void doRefer({
                    to: here.returnStation!,
                    toUser: here.returnTo,
                    note: t('refer.backNote', { desk: deskName(myStation) }),
                    comeBack: false,
                    message: t('refer.sentBack', { name: here.returnName ?? '' }),
                    ask: {
                      title: t('confirm.visit.sendBack', {
                        name: patient,
                        person: here.returnName ?? '',
                        desk: deskName(here.returnStation!),
                      }),
                      body: t('confirm.visit.sendBackBody', { person: here.returnName ?? '' }),
                      yes: t('confirm.visit.sendBackYes'),
                    },
                  })
                }
              >
                <CornerDownLeft size={16} aria-hidden="true" />
                {t('refer.sendBack', {
                  name: here.returnName ?? '',
                  desk: deskName(here.returnStation),
                })}
              </Button>
            )}
          </div>
        )}

        <p className="text-ink-2 m-0 text-[14px]">{t('visit.next.sectionLead')}</p>
        {/* a tile wide enough for a two-word section name on one line ("Soins dentaires",
            "Ibipimo by’ibanze"): at 9.5rem half the tiles of a tablet took two lines */}
        <div
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))] gap-2"
          role="radiogroup"
          aria-label={t('visit.next.section')}
        >
          {SECTIONS.map((s) => {
            const Icon = SECTION_ICON[s]
            const on = section === s
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setSection(on ? null : s)
                  setPerson('')
                }}
                className={cn(
                  'flex min-h-9 items-center gap-2 rounded-md border px-3 py-1 text-left text-[14px] font-semibold transition-colors',
                  on
                    ? 'border-primary bg-primary text-on-primary'
                    : 'border-border bg-card text-ink-2 hover:bg-hover',
                )}
              >
                <Icon size={16} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 leading-tight">{sectionName(s, t)}</span>
              </button>
            )
          })}
        </div>

        {/* the section chosen: anyone in it (the first one free takes), or one person of it */}
        {section && (
          <div className="flex flex-col gap-3">
            <WhoPicker
              name={`next-${encounterId}`}
              title={t('sendPatient.whoTitle', { service: name })}
              anyone={t('sendPatient.anyoneIn', { service: name })}
              data={staff}
              loading={isLoading}
              value={person}
              onChange={setPerson}
              empty={t('sendPatient.nobody', { service: name })}
            />
            {formOffered && (
              <label className="flex items-start gap-2 text-[14px]">
                <input
                  type="checkbox"
                  className="accent-primary mt-0.5 size-4 flex-none"
                  checked={withForm}
                  onChange={(e) => {
                    setWithForm(e.target.checked)
                    // the form starts with what the visit knows and the reason already typed
                    if (e.target.checked)
                      setDetails((old) => ({
                        ...EMPTY_INSIDE,
                        ...insideForm?.prefill,
                        ...(old.reason || old.condition ? old : {}),
                        reason: old.reason || note,
                      }))
                    else setNote(details.reason)
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-semibold">{t('insideTransfer.tick')}</span>
                  <span className="text-ink-3 block text-[13px]">
                    {t('insideTransfer.tickHint')}
                  </span>
                </span>
              </label>
            )}
            {formOn ? (
              <InsideTransferFields
                value={details}
                onChange={setDetails}
                confirmed={insideForm?.confirmed}
                picks={insideForm?.picks}
              />
            ) : (
              <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
                {t('refer.why')}
                <textarea
                  rows={2}
                  className="border-border bg-card focus:border-primary rounded-md border px-2.5 py-2 text-[14px] font-normal outline-none"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            )}
            {!isReception && (
              <label className="flex items-start gap-2 text-[14px]">
                <input
                  type="checkbox"
                  className="accent-primary mt-0.5 size-4"
                  checked={comeBack}
                  onChange={(e) => setComeBack(e.target.checked)}
                />
                <span>
                  <span className="block font-semibold">{t('refer.comeBack')}</span>
                  <span className="text-ink-3 block text-[13px]">{t('refer.comeBackHint')}</span>
                </span>
              </label>
            )}
            <Button
              variant="success"
              disabled={sending}
              className="self-start"
              onClick={() =>
                formOn
                  ? void doTransfer()
                  : void doRefer({
                      to: section === 'triage' ? 'triage' : SERVICE_DESK[section],
                      toUser: person || null,
                      service: section === 'triage' ? null : section,
                      note,
                      comeBack: !isReception && comeBack,
                      message: t('refer.done', { to: chosen ? `${chosen.name} (${name})` : name }),
                      ask: {
                        title: t('confirm.visit.refer', {
                          name: patient,
                          to: chosen ? `${chosen.name} (${name})` : name,
                        }),
                        body: t(
                          !isReception && comeBack
                            ? 'confirm.visit.referBackBody'
                            : 'confirm.visit.referBody',
                        ),
                        yes: t('confirm.visit.sendYes'),
                      },
                    })
              }
            >
              <Send size={16} aria-hidden="true" />
              {chosen
                ? t('sendPatient.goToPerson', { name: chosen.name })
                : t('sendPatient.goTo', { desk: name })}
            </Button>
          </div>
        )}

        {(!isReception || onBook) && (
          <div className="border-border flex flex-wrap gap-2 border-t pt-3">
            {!isReception && (
              <Button
                variant="tint-mint"
                disabled={sending}
                onClick={() => void toCashier()}
                className="justify-start"
              >
                <Wallet size={18} aria-hidden="true" />
                {t('visit.next.toCashier')}
              </Button>
            )}
            {/* the patient must come back: their next appointment, before they leave */}
            {onBook && (
              <Button variant="tint-violet" onClick={onBook} className="justify-start">
                <CalendarPlus size={18} aria-hidden="true" />
                {t('followUp.bookFollowUp')}
              </Button>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  )
}
