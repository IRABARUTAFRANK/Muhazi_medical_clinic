import { useState, type CSSProperties } from 'react'
import { Baby as BabyIcon, Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate } from '@mmc/shared'
import { OpenFileLink } from '@/components/clinical/file-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { fetchBirth, usePatientFamily } from '@/lib/api/maternity'
import { maternityKnown } from '@/lib/api/permissions'
import { openPrintWindow } from '@/lib/doc-style'
import { buildBirthCertificateHtml, buildBirthSummaryHtml } from '@/lib/maternity-docs'
import { useLetterhead } from '@/lib/report-parts'

/**
 * 0265 · On a patient's file: for a baby born at the clinic, its birth and its mother; for a
 * mother, her children born at the clinic, each with its own file. Whoever records births prints
 * the birth paper and the birth summary again from here.
 */
export function FamilyCard({ patientId, printedBy }: { patientId: string; printedBy: string }) {
  const { t } = useTranslation()
  const letterhead = useLetterhead()
  const { data } = usePatientFamily(patientId, maternityKnown())
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!data || (!data.born && data.children.length === 0)) return null
  const day = (iso: string) => formatDate(new Date(iso))
  const grams = (g: number | null) => (g != null ? `${g.toLocaleString('en-US')} g` : null)

  const print = async (birthId: string, newbornId: string | null) => {
    const key = `${birthId}:${newbornId ?? ''}`
    setBusy(key)
    setError(null)
    try {
      const birth = await fetchBirth(birthId)
      const baby = birth?.babies.find((k) => k.id === newbornId)
      if (!birth || (newbornId && !baby)) throw new Error(t('maternity.err.mat_missing'))
      const html = baby
        ? buildBirthCertificateHtml(
            { birth, baby, clinic: letterhead, printedBy },
            {},
            { autoPrint: true },
          )
        : buildBirthSummaryHtml({ birth, clinic: letterhead, printedBy }, {}, { autoPrint: true })
      if (!openPrintWindow(html)) setError(t('report.popupBlocked'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="anim-enter" style={{ '--i': 1 } as CSSProperties}>
      <CardHeader icon={BabyIcon}>
        <span>{t(data.born ? 'maternity.family.born' : 'maternity.family.children')}</span>
      </CardHeader>
      <CardBody className="gap-2.5">
        {data.born && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="min-w-0 flex-1 basis-48 text-[14px]">
              <span className="block font-semibold [overflow-wrap:anywhere]">
                {[day(data.born.bornAt), grams(data.born.weightG), data.born.number]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="text-ink-2 flex min-w-0 flex-wrap items-center gap-x-2 text-[13px]">
                <span className="[overflow-wrap:anywhere]">
                  {t('maternity.born.mother', { name: data.born.mother })}
                </span>
                <OpenFileLink patientId={data.born.motherId}>
                  {data.born.motherFileNumber}
                </OpenFileLink>
              </span>
              {data.born.regNo && (
                <span className="text-ink-3 block text-xs [overflow-wrap:anywhere]">
                  {t('maternity.baby.registered', { number: data.born.regNo })}
                </span>
              )}
            </span>
            {data.mayOpen && (
              <Button
                size="sm"
                variant="tint-grey"
                loading={busy === `${data.born.birthId}:${data.born.newbornId}`}
                onClick={() => void print(data.born!.birthId, data.born!.newbornId)}
              >
                <Printer size={14} aria-hidden="true" />
                {t('maternity.baby.paper')}
              </Button>
            )}
          </div>
        )}
        {data.children.map((c) => (
          <div
            key={c.newbornId}
            className="border-border flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-2.5 first:border-t-0 first:pt-0"
          >
            <span className="min-w-0 flex-1 basis-48 text-[14px]">
              <span className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {c.name ?? t('maternity.family.noFile')}
                </span>
                {c.outcome !== 'alive' && (
                  <Badge tone="red">{t(`maternity.o.outcome.${c.outcome}`)}</Badge>
                )}
              </span>
              <span className="text-ink-2 block text-[13px] [overflow-wrap:anywhere]">
                {[
                  day(c.bornAt),
                  c.sex !== 'unknown' ? t(`register.sexes.${c.sex}`) : null,
                  grams(c.weightG),
                  c.number,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {c.patientId && <OpenFileLink patientId={c.patientId}>{c.fileNumber}</OpenFileLink>}
            {data.mayOpen && c.outcome === 'alive' && (
              <Button
                size="sm"
                variant="tint-grey"
                loading={busy === `${c.birthId}:${c.newbornId}`}
                onClick={() => void print(c.birthId, c.newbornId)}
              >
                <Printer size={14} aria-hidden="true" />
                {t('maternity.baby.paper')}
              </Button>
            )}
            {data.mayOpen && (
              <Button
                size="sm"
                variant="tint-grey"
                loading={busy === `${c.birthId}:`}
                onClick={() => void print(c.birthId, null)}
              >
                <Printer size={14} aria-hidden="true" />
                {t('maternity.birth.summary')}
              </Button>
            )}
          </div>
        ))}
        {error && (
          <span role="alert" className="text-red text-xs font-semibold">
            {error}
          </span>
        )}
      </CardBody>
    </Card>
  )
}
