import { useState } from 'react'
import { Check, CircleAlert, Type } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { IconChip } from '@/components/dash/kit'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Flash } from '@/components/ui/flash'
import { Select } from '@/components/ui/select'
import { useSavePrintFonts, useStaffSettings } from '@/lib/api/settings'
import { printFontSample } from '@/lib/doc-style'
import {
  DEFAULT_PRINT_FONTS,
  PRINT_FONTS,
  PRINT_FONT_NAMES,
  type PrintFont,
  type PrintFontChoice,
} from '@/lib/print-fonts'

const PARTS = ['documents', 'receipts'] as const

/**
 * 0253 · Manager: the typeface of the printed papers. One for the documents (reports,
 * prescriptions, results), one for the receipts and medicine labels; a sample line under each
 * shows the typeface chosen.
 */
export function PrintFontsCard() {
  const { t } = useTranslation()
  const { data } = useStaffSettings()
  const save = useSavePrintFonts()
  const [draft, setDraft] = useState<PrintFontChoice | null>(null)
  const [saved, setSaved] = useState(false)
  const kept = data?.printFonts ?? DEFAULT_PRINT_FONTS
  const now = draft ?? kept
  const changed = PARTS.some((p) => now[p] !== kept[p])
  // the bundled typefaces, so a sample line is drawn in them here too
  const faces = PRINT_FONTS.map((f) => printFontSample(f).css).join('')

  return (
    <Card className="anim-enter">
      <style>{faces}</style>
      <CardHeader hue="grey">
        <span className="inline-flex items-center gap-2.5">
          <IconChip icon={Type} tint="teal" />
          {t('settings.printFonts.title')}
        </span>
      </CardHeader>
      <CardBody className="gap-3">
        <p className="text-ink-2 m-0 text-[14px]">{t('settings.printFonts.lead')}</p>
        {/* side by side, the two lists stay on one line whatever the length of their names: each
            column takes the rows of the grid (name + list, then the sample) */}
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @md:gap-y-1.5">
          {PARTS.map((part) => (
            <div
              key={part}
              className="flex min-w-0 flex-col gap-1.5 @md:row-span-2 @md:grid @md:grid-rows-subgrid"
            >
              <Select
                label={t(`settings.printFonts.${part}`)}
                wrapperClassName="justify-end"
                value={now[part]}
                onChange={(e) => {
                  setDraft({ ...now, [part]: e.target.value as PrintFont })
                  setSaved(false)
                }}
              >
                {PRINT_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {PRINT_FONT_NAMES[f]}
                    {f === DEFAULT_PRINT_FONTS[part] ? ` · ${t('settings.printFonts.usual')}` : ''}
                  </option>
                ))}
              </Select>
              <p
                className="border-border m-0 rounded-md border bg-white px-3 py-2 text-[15px] break-words text-black"
                style={{ fontFamily: printFontSample(now[part]).stack }}
              >
                {t(`settings.printFonts.sample.${part}`)}
              </p>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={!changed}
            onClick={async () => {
              await save.mutateAsync(now)
              setDraft(null)
              setSaved(true)
            }}
          >
            <Check size={16} aria-hidden="true" />
            {t('settings.lock.save')}
          </Button>
        </div>
        {saved && <Flash onClose={() => setSaved(false)}>{t('settings.printFonts.saved')}</Flash>}
        {save.error && (
          <p
            role="alert"
            className="border-red/30 bg-red-bg text-red m-0 flex items-start gap-2 rounded-md border px-3 py-2 text-[14px] font-medium"
          >
            <CircleAlert size={16} aria-hidden="true" className="mt-0.5 flex-none" />
            {save.error.message}
          </p>
        )}
      </CardBody>
    </Card>
  )
}
