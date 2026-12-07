import { useState } from 'react'
import { Eye, Printer } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { StaffUser } from '@mmc/shared'
import { useAskRxPrint } from '@/components/clinical/rx-print-ask'
import { Button } from '@/components/ui/button'
import { Flash } from '@/components/ui/flash'
import { ApiError } from '@/lib/api/errors'
import {
  fetchVisitClinical,
  useClinicalActions,
  type DocPerson,
  type PrescriptionNumber,
} from '@/lib/api/patients'
import { registrationText, useMyCredentials } from '@/lib/api/staff'
import { buildPrescriptionHtml } from '@/lib/prescription-doc'
import { useLetterhead } from '@/lib/report-parts'
import { roleLabel } from '@/lib/roles'
import type { RxVisitGroup } from '@/lib/rx-groups'
import { rxDocOfVisit } from '@/lib/rx-of-visit'
import { supabase } from '@/lib/supabase'

/*
 * 0254 · A prescription on the Prescriptions page is a paper (Frank: "to view the document I
 * printed and another option to print it if possible"): "View" opens the same paper the visit
 * prints, without printing; "Print" asks about the registration number as the visit does, then
 * prints. The paper is built from the visit itself (lib/rx-of-visit.ts), never from this list.
 */
export function RxDocActions({
  visit,
  patient,
  user,
}: {
  visit: RxVisitGroup
  patient: { name: string; fileNumber: string }
  user: StaffUser
}) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const actions = useClinicalActions(visit.encounterId)
  const letterhead = useLetterhead()
  const askRxPrint = useAskRxPrint()
  const { data: creds } = useMyCredentials(user.id)
  const [busy, setBusy] = useState<'view' | 'print' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const docPerson = (p: DocPerson) => ({
    name: p.name,
    title: p.specialty?.trim() || t(`staff.roles.${p.role}`, { defaultValue: p.role }),
    registrationNo: registrationText(p),
  })
  const me = {
    name: user.name,
    title: creds?.specialty?.trim() || roleLabel(user, t),
    registrationNo: registrationText(creds),
  }

  const open = async (how: 'view' | 'print') => {
    if (busy) return
    setError(null)
    let showRegistration = false
    if (how === 'print') {
      // the window opens on this answer's click (a browser blocks one opened long after a click)
      const ask = await askRxPrint()
      if (!ask.ok) return
      showRegistration = ask.showRegistration
    }
    const w = window.open('', '_blank')
    if (!w) return setError(t('report.popupBlocked'))
    setBusy(how)
    try {
      // the paper's own number: the same one while no medicine was added since
      let rx: PrescriptionNumber | null = null
      try {
        rx = await actions.prescriptionNumber.mutateAsync()
      } catch (e) {
        // the sample clinic's list is not tied to its sample visits
        if (supabase) throw e
      }
      const data = await qc.fetchQuery({
        queryKey: ['visit', visit.encounterId, 'clinical'],
        queryFn: () => fetchVisitClinical(visit.encounterId),
      })
      const doc = rxDocOfVisit({
        data,
        rx,
        patient,
        clinic: letterhead,
        me,
        docPerson,
        doctorTitle: t('staff.roles.doctor'),
        printedBy: user.name,
        showRegistration,
      })
      // a visit whose record this reader no longer opens: the medicines as this list has them
      if (!doc.medicines.length)
        doc.medicines = visit.lines
          .filter((r) => r.supply === 'outside' && !r.cancelled)
          .map((r) => ({
            name: r.item,
            quantity: r.quantity,
            dose: r.dose,
            route: null,
            frequency: r.frequency,
            days: r.days,
            instructions: r.instructions,
          }))
      if (!doc.medicines.length) {
        w.close()
        return setError(t('rxDoc.noLines'))
      }
      w.document.open()
      w.document.write(buildPrescriptionHtml(doc, {}, { autoPrint: how === 'print' }))
      w.document.close()
    } catch (e) {
      w.close()
      setError(
        e instanceof ApiError && e.hint === 'no_lines'
          ? t('rxDoc.noLines')
          : e instanceof Error
            ? e.message
            : String(e),
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="tint-grey"
          loading={busy === 'view'}
          disabled={busy !== null}
          onClick={() => void open('view')}
        >
          <Eye size={16} aria-hidden="true" />
          {t('doctorLists.rxDocs.view')}
        </Button>
        <Button
          size="sm"
          variant="tint-teal"
          loading={busy === 'print'}
          disabled={busy !== null}
          onClick={() => void open('print')}
        >
          <Printer size={16} aria-hidden="true" />
          {t('doctorLists.rxDocs.print')}
        </Button>
      </div>
      {error && (
        <Flash tone="error" onClose={() => setError(null)}>
          {error}
        </Flash>
      )}
    </div>
  )
}
