import i18next from 'i18next'
import { disabilityWords } from '@/lib/disability'
import { said } from '@/lib/present'
import {
  FEEDBACK_OUTCOMES,
  TRANSFER_CONDITIONS,
  TRANSFER_KINDS,
  TRANSFER_TRANSPORTS,
  referringServiceName,
  type Transfer,
  type TransferAddress,
} from '@/lib/api/transfers'
import { registrationText } from '@/lib/api/staff'
import { extraWords, filledSections, sectionsOf, type ExtraField } from '@/lib/transfer-forms'
import {
  DASH,
  allergyHtml,
  allergyList,
  chipHtml,
  dobWithAge,
  docDate,
  docDateTime,
  docNumber,
  documentHtml,
  esc,
  escLines,
  letterheadHtml,
  makeDocLabels,
  runInHtml,
  signatureHtml,
  titleBlockHtml,
  type ChipTone,
  type FontUrls,
  type Letterhead,
  type TFn,
} from './doc-style'

/**
 * 0255 · The patient transfer note: the paper given with a patient sent to another facility
 * (Frank: "a document to give, sign and write the transfer, so that it is an official
 * operation").
 *
 * 0258 · Drawn after the Ministry of Health's EXTERNAL TRANSFER FORM (Facility transfer forms,
 * 2020), part by part and in its order: who refers and who receives, the client, the dates and
 * times, the type of transfer, the reason, the significant findings (clinical presentation,
 * disability, vital signs, laboratory, diagnosis, procedures and treatments), the transport, the
 * insurance, the referring provider with signature and stamp; then the two parts the receiving
 * facility fills in and sends back: "Referral feedback" and "Counter-referral". Once the clinic
 * has typed that answer in, the paper prints it instead of the blanks. An A4 sheet in the look of
 * every other paper (lib/doc-style.ts).
 *
 * 0261 · A note written on the Ministry's NEONATAL TRANSFER FORM or on its ANC, DELIVERY AND PNC
 * EXTERNAL TRANSFER FORM carries that form's title and, after the significant findings, that
 * form's own sections in its order (lib/transfer-forms.ts): only the parts that were filled in.
 *
 * 0272 · The paper set in order (Frank, 2026-12-11: "the treatments, it is like they are the same
 * sentence … put the transfer form in an ordered way", and of the patient's details: "enhance the
 * design and correct it to have a clear order"). Every block is a grid of cells, each a small name
 * over its answer: the patient (name, file, telephone · birth, sex, weight · district, sector,
 * cell, village · caregiver · insurance), who refers beside who receives, the journey. The
 * significant findings are a list of rows, the name on the left: each line typed is a line of its
 * own (the treatments numbered, a test's name told from its result), the vital signs a small table.
 *
 * 0273 · The same paper to fill in by hand (`blank`): every part of the Ministry's form is
 * printed, what the transfer holds as words, the rest as lines to write on and circles to tick,
 * the special forms with every one of their parts.
 */
export interface TransferDoc {
  transfer: Transfer
  clinic: Letterhead
  /** The age and sex as the screens say them, when the note has no date of birth. */
  ageSex?: string | null
  printedBy?: string | null
  /**
   * 0273 · The paper to fill in by hand: nothing is left out, what the transfer does not hold is
   * a line to write on or circles to tick. The transfer then holds only what is to be printed
   * (empty words elsewhere, `at` empty for no date).
   */
  blank?: boolean
  /** With `blank`: the type of transfer is printed as chosen (else its circles). */
  kindChosen?: boolean
}

const URGENCY_TONE: Record<string, ChipTone> = {
  emergency: 'alert',
  urgent: 'warn',
  routine: 'muted',
  follow_up: 'info',
}

/**
 * 0275 · The marks of a paper to fill in by hand, shared by the three transfer papers: a line to
 * write on, a short line after a name, circles (or squares) to tick.
 */
export const HAND_CSS = `
.tf-rule { display: block; border-bottom: 0.5pt solid var(--rule); height: 1.35em; }
.tf-fill { display: inline-block; flex: 1 1 14mm; min-width: 14mm; border-bottom: 0.5pt solid var(--rule); height: 1.15em; }
.tf-fill.w { flex-basis: 100%; height: 1.5em; }
.tf-opts { display: flex; flex-wrap: wrap; align-items: center; gap: 1.5pt 10pt; }
.tf-opt { display: inline-flex; align-items: center; gap: 3pt; }
.tf-o { display: inline-block; flex: none; width: 3mm; height: 3mm; border: 0.6pt solid var(--ink-2); border-radius: 50%; background: #ffffff; }
.tf-o.sq { border-radius: 0.5mm; }
.tf-opt .tf-fill { flex: none; width: 22mm; }
.tf-lines { margin: 0 0 6pt; }
.hand-k { margin: 6pt 0 1pt; font-weight: 600; }
`
/** A line to write on. */
export const handRule = '<span class="tf-rule"></span>'
/** `n` lines to write on, one under the other. */
export const handLines = (n: number): string =>
  `<div class="tf-lines">${handRule.repeat(Math.max(1, n))}</div>`
/** A name in bold over its lines to write on. */
export const handBlock = (label: string, n: number): string =>
  `<p class="hand-k">${esc(label)}:</p>${handLines(n)}`
/** Choices to tick by hand, one circle each. */
export const handCircles = (words: string[]): string =>
  `<span class="tf-opts">${words
    .map((s) => `<span class="tf-opt"><span class="tf-o"></span>${esc(s)}</span>`)
    .join('')}</span>`

/** The rules of the transfer papers (the blocks of paperParts, the receiving facility's part). */
export const TRANSFER_CSS = `${HAND_CSS}
.tr-h { margin-top: 9pt; }
.tr-reason { margin: 0 0 6pt; font-weight: 600; }
.tr-sec { break-inside: avoid; page-break-inside: avoid; }
.tr-sec h3 { margin: 7pt 0 2pt; font-size: inherit; font-weight: 700; color: var(--ink); }
.tr-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1pt 14pt; }
.tr-grid > p.runin { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.tr-grid > p.wide { grid-column: 1 / -1; }
html:is(.pw-xs, .pw-s) .tr-grid { grid-template-columns: 1fr; }
.tf-box { background: var(--panel); border: 0.5pt solid var(--hair); border-radius: 2pt; padding: 2pt 7pt 3pt; margin: 0 0 6pt; break-inside: avoid; page-break-inside: avoid; }
.tf-head { margin: 3pt 0 1pt; font-size: var(--fs-table); font-weight: 700; color: var(--accent-ink); }
.tf-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); column-gap: 5mm; }
.tf-box.c2 .tf-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.tf-row + .tf-row { border-top: 0.5pt solid var(--hair); }
.tf-c { display: flex; flex-direction: column; min-width: 0; padding: 2.5pt 0 3pt; overflow-wrap: anywhere; }
.tf-c.s2 { grid-column: span 2; }
.tf-c.s3 { grid-column: span 3; }
.tf-c.s4 { grid-column: 1 / -1; }
.tf-c > .k { font-size: var(--fs-small); font-weight: 600; color: var(--ink-2); line-height: 1.25; }
.tf-c > .v { font-size: var(--fs-body); line-height: 1.3; min-height: 1.3em; }
.tf-c > .v.b { font-weight: 700; }
.tf-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 4mm; align-items: stretch; }
.tf-list { margin: 0 0 6pt; border-top: 0.5pt solid var(--hair); }
.tf-li { display: grid; grid-template-columns: 40mm minmax(0, 1fr); column-gap: 4mm; padding: 3.5pt 0; border-bottom: 0.5pt solid var(--hair); break-inside: avoid; page-break-inside: avoid; }
.tf-li:last-child { border-bottom: 0; }
.tf-li > .k { font-size: var(--fs-table); font-weight: 600; color: var(--ink-2); }
.tf-li > .v { min-width: 0; overflow-wrap: anywhere; }
.tf-li ul, .tf-li ol { margin: 0; padding-left: 4.5mm; }
.tf-li li { margin: 0 0 1pt; padding-left: 0.5mm; }
.tf-li li b { font-weight: 600; }
.tf-vit { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1pt 6mm; }
.tf-vit > span { display: flex; align-items: flex-end; justify-content: space-between; gap: 2mm; min-width: 0; border-bottom: 0.5pt dotted var(--hair); }
.tf-vit i { font-style: normal; color: var(--ink-2); }
.tf-vit b { font-weight: 600; text-align: right; }
.tf-vit > span.w { border-bottom: 0; padding-top: 2pt; }
.tf-vit > span.w .tf-fill { flex: 1 1 10mm; min-width: 10mm; }
.tr-grid > p.runin.tf-bl { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 2pt 5pt; margin: 2pt 0; }
html:is(.pw-xs, .pw-s) .tf-row, html:is(.pw-xs, .pw-s) .tf-box.c2 .tf-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
html:is(.pw-xs, .pw-s) .tf-c:is(.s3, .s4) { grid-column: 1 / -1; }
html:is(.pw-xs, .pw-s) .tf-two, html:is(.pw-xs, .pw-s) .tf-li, html:is(.pw-xs, .pw-s) .tf-vit { grid-template-columns: minmax(0, 1fr); }
.tr-back { margin-top: 12pt; padding: 8pt 10pt 10pt; border: 0.75pt dashed var(--line); border-radius: 3pt; break-inside: avoid; page-break-inside: avoid; }
.tr-back h2 { margin-top: 0; }
.tr-back h2 + h2, .tr-back .tr-h2 { margin-top: 10pt; }
.tr-back p { margin: 0 0 5pt; color: var(--ink-2); font-size: var(--fs-small); }
.tr-back p.runin { color: var(--ink); font-size: inherit; }
.tr-back .row { display: flex; flex-wrap: wrap; gap: 4pt 14pt; margin-top: 7pt; }
.tr-back .row > span { display: inline-flex; align-items: flex-end; gap: 4pt; min-width: 0; flex: 1 1 60mm; }
.tr-back .row.three > span { flex-basis: 40mm; }
.tr-back .k { font-weight: 600; white-space: nowrap; }
.tr-back .ln { flex: 1 1 20mm; min-width: 20mm; border-bottom: 0.5pt solid var(--rule); height: 1.2em; }
.tr-back .wide { display: block; border-bottom: 0.5pt solid var(--rule); height: 7mm; }
.tr-back .opts { display: flex; flex-wrap: wrap; align-items: center; gap: 3pt 12pt; margin-top: 7pt; }
.tr-back .opt { display: inline-flex; align-items: center; gap: 4pt; }
.tr-back .o { display: inline-block; width: 3.2mm; height: 3.2mm; border: 0.6pt solid var(--ink-2); border-radius: 50%; flex: none; }
html:is(.pw-xs, .pw-s) .tr-back .row > span { flex-basis: 100%; }
`

/** "Gatsibo, Kiramuruzi, Akabuga, Gakoni": the parts of the address that are known, in the form's order. */
export const addressLine = (a: TransferAddress | null | undefined): string | null => {
  const parts = [a?.district, a?.sector, a?.cell, a?.village]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : null
}

/** The lines typed in a box, each trimmed, the empty ones left out. */
const linesOf = (s: string | null | undefined): string[] =>
  (s ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

/** "FULL BLOOD COUNT: all values normal" → the name told from what follows it. */
const withLead = (line: string): string => {
  const m = /^([^:]{2,60}):\s+(.+)$/.exec(line)
  return m ? `<b>${esc(m[1]!)}:</b> ${esc(m[2]!)}` : esc(line)
}

/**
 * What was typed in a box, in order: one line stays a line, several become a list (numbered for
 * what was done one after the other); `lead` tells a name from what follows its colon.
 */
export function listHtml(
  text: string | null | undefined,
  o: { ordered?: boolean; lead?: boolean } = {},
): string {
  const lines = linesOf(text)
  if (lines.length === 0) return ''
  const one = o.lead ? withLead : esc
  if (lines.length === 1) return one(lines[0]!)
  const tag = o.ordered ? 'ol' : 'ul'
  return `<${tag}>${lines.map((l) => `<li>${one(l)}</li>`).join('')}</${tag}>`
}

/** "Temperature: 37 °C · Pulse: 72 bpm" → a small table, each sign beside its value. */
export function vitalsHtml(text: string | null | undefined): string {
  const parts = (text ?? '')
    .split(/\r?\n|\s·\s/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return ''
  const pair = (s: string) => /^([^:]{1,40}):\s*(.+)$/.exec(s)
  if (parts.length === 1 && !pair(parts[0]!)) return esc(parts[0]!)
  return `<div class="tf-vit">${parts
    .map((s) => {
      const m = pair(s)
      return m ? `<span><i>${esc(m[1]!)}</i><b>${esc(m[2]!)}</b></span>` : `<span>${esc(s)}</span>`
    })
    .join('')}</div>`
}

/** A cell of a block of the transfer papers: a small name over its answer. */
export interface PaperCell {
  label: string
  value?: string | null
  /** Ready-made HTML (circles to tick) in place of the words. */
  html?: string | null
  span?: 2 | 3 | 4
  strong?: boolean
  /**
   * 0280 · A detail of the patient (telephone, address, next of kin, insurance): the cell is
   * always printed. What was typed only to fill a box ("XXxxxxx", "---") is not an answer;
   * with no answer the paper shows a dash, or by hand a line to write on.
   */
  detail?: boolean
}

/**
 * 0277 · The blocks the transfer papers are drawn with (the external form since 0272, the
 * internal form since 0277): cells in rows inside a box, choices to tick, the rows of the
 * findings. `blank`: a paper to fill in by hand, where an empty part is a line to write on
 * instead of being left out.
 */
export function paperParts(blank: boolean) {
  const rule = '<span class="tf-rule"></span>'
  const fill = '<span class="tf-fill"></span>'
  /** A cell: its name over its answer. Empty: left out, or a line to write on (by hand). */
  const cell = (c: PaperCell): string => {
    const text = c.detail ? (said(c.value) ?? '') : (c.value ?? '').trim()
    if (!c.html && !text && !blank && !c.detail) return ''
    return `<div class="tf-c${c.span ? ` s${c.span}` : ''}"><span class="k">${esc(c.label)}</span><span class="v${c.strong ? ' b' : ''}">${c.html || (text ? escLines(text) : blank ? rule : DASH)}</span></div>`
  }
  const row = (...cells: (PaperCell | null)[]): string => {
    const html = cells.map((c) => (c ? cell(c) : '')).join('')
    return html ? `<div class="tf-row">${html}</div>` : ''
  }
  const box = (rows: string[], o: { head?: string; two?: boolean } = {}): string => {
    const html = rows.join('')
    return html
      ? `<section class="tf-box${o.two ? ' c2' : ''}">${o.head ? `<div class="tf-head">${esc(o.head)}</div>` : ''}${html}</section>`
      : ''
  }
  /** Choices to tick by hand: circles for one of them, squares for several; `other`: with a line. */
  const circles = (words: string[], o: { square?: boolean; other?: string } = {}): string =>
    `<span class="tf-opts">${words
      .map(
        (s) =>
          `<span class="tf-opt"><span class="tf-o${o.square ? ' sq' : ''}"></span>${esc(s)}${s === o.other ? `: ${fill}` : ''}</span>`,
      )
      .join('')}</span>`
  /** A row of the findings: its name on the left. Empty: left out, or lines to write on. */
  const li = (label: string, html: string, lines = 1): string =>
    !html && !blank
      ? ''
      : `<div class="tf-li"><div class="k">${esc(label)}</div><div class="v">${html || rule.repeat(lines)}</div></div>`
  return { rule, fill, cell, row, box, circles, li }
}

/** By hand: "None" or "Yes", with a line for the kind of disability. */
export const disabilityToTick = (t: TFn): string =>
  `<span class="tf-opts"><span class="tf-opt"><span class="tf-o"></span>${esc(t('disability.none'))}</span><span class="tf-opt"><span class="tf-o"></span>${esc(t('disability.yes'))}: <span class="tf-fill"></span></span></span>`

/** The transfer note's full HTML (A4 portrait), ready to print. */
export function buildTransferHtml(
  d: TransferDoc,
  l: { t?: TFn; lang?: string } = {},
  opts: { autoPrint?: boolean; printedAt?: Date; fonts?: FontUrls } = {},
): string {
  const t: TFn = l.t ?? ((key, vars) => i18next.t(key, vars ?? {}) as string)
  const lang = l.lang ?? i18next.resolvedLanguage ?? i18next.language ?? 'en'
  const dl = makeDocLabels(t)
  const w = (key: string, vars: Record<string, unknown> = {}) =>
    t(`patientTransfer.doc.${key}`, vars)
  const x = d.transfer
  const p = x.patientDoc ?? {}
  const blank = d.blank === true
  const printedAt = opts.printedAt ?? new Date()
  const form = x.form ?? 'general'
  const title = form === 'general' ? w('title') : t(`transferForm.doc.${form}`)

  const { rule, fill, row, box, circles, li } = paperParts(blank)
  type Cell = PaperCell

  // ---------------------------------------------------------------- the patient
  const sex = p.sex && p.sex !== 'unknown' ? t(`register.sexes.${p.sex}`) : null
  const dob =
    dobWithAge(p.birthDate ?? null, dl, x.at ? new Date(x.at) : printedAt) || d.ageSex || null
  // 0280: a dash for a detail the paper was given and that is empty; a paper that was not given
  // the patient's details (an older note, a reader of the identity only) says nothing of them
  const given = !!x.patientDoc
  const a = x.address
  const place = (k: 'district' | 'sector' | 'cell' | 'village'): Cell => ({
    label: t(`file.fields.${k}`),
    value: a?.[k] ?? null,
    detail: true,
  })
  // "None" only when the note knows the patient's cover (a reader of the record)
  const insurance = p.insurer
    ? p.insurer
    : x.patientDoc && 'insurer' in x.patientDoc
      ? w('insuranceNone')
      : null
  const insuranceOpen = blank && !insurance
  const patientBox = box([
    row(
      { label: dl.name, value: x.patient, span: 2, strong: true },
      { label: dl.fileNo, value: x.fileNumber },
      { label: dl.phone, value: p.phone, detail: given },
    ),
    row(
      { label: dl.dateOfBirth, value: dob },
      {
        label: dl.sex,
        value: sex,
        html:
          blank && !sex ? circles([t('register.sexes.female'), t('register.sexes.male')]) : null,
      },
      {
        label: dl.weightKg,
        value: typeof p.weightKg === 'number' ? docNumber(p.weightKg) : null,
        detail: given,
      },
    ),
    row(place('district'), place('sector'), place('cell'), place('village')),
    row(
      { label: w('caregiver'), value: x.caregiver, span: 2, detail: true },
      {
        label: w('caregiverPhone'),
        value: said(x.caregiver) || blank ? x.caregiverPhone : null,
        span: 2,
        detail: true,
      },
    ),
    row(
      {
        label: w('insurance'),
        value: insurance,
        html: insuranceOpen
          ? circles([w('cbhi'), 'RSSB', 'MMI', w('other'), w('insuranceNone')], {
              other: w('other'),
            })
          : null,
        span: insuranceOpen ? 3 : 2,
        detail: given,
      },
      insuranceOpen || p.insurer
        ? {
            label: dl.memberNo,
            value: p.memberNo,
            span: insuranceOpen ? undefined : 2,
            detail: true,
          }
        : null,
    ),
  ])
  // the allergies only when the note carries them (a reader of the record): a paper never says
  // "not recorded" for what it was simply not given
  const allergies =
    x.patientDoc && ('allergies' in x.patientDoc || x.patientDoc.allergiesNone !== undefined)
      ? allergyHtml(p.allergiesNone ? [] : allergyList(p.allergies ?? null), dl)
      : ''

  // ---------------------------------------------------------------- who refers, who receives
  const fromBox = box(
    [
      row({ label: w('fromFacility'), value: d.clinic.legalName, span: 2, strong: true }),
      row(
        { label: w('fromUnit'), value: referringServiceName(t, x.fromUnit) },
        { label: w('address'), value: d.clinic.addressLine },
      ),
      row(
        { label: w('arrivedAt'), value: x.arrivedAt ? docDateTime(x.arrivedAt) : null },
        { label: w('leftAt'), value: x.at ? docDateTime(x.at) : null },
      ),
    ],
    { head: w('refers'), two: true },
  )
  const toBox = box(
    [
      row({ label: w('facility'), value: x.facility, span: 2, strong: true }),
      row(
        { label: w('department'), value: x.department },
        { label: w('calledAt'), value: x.calledAt },
      ),
      row(
        { label: w('contact'), value: x.contact },
        { label: w('contactPhone'), value: x.contactPhone },
      ),
    ],
    { head: w('receives'), two: true },
  )
  const transport = x.transport
    ? `${t(`patientTransfer.transports.${x.transport}`)}${
        x.transport === 'other' && x.transportNote?.trim() ? `: ${x.transportNote.trim()}` : ''
      }`
    : null
  // the time the ambulance was called: for a patient who goes by ambulance (an older note may
  // hold it without saying how the patient went)
  const ambulance: Cell | null =
    x.transport === 'ambulance' || !x.transport
      ? { label: w('ambulanceAt'), value: x.ambulanceAt }
      : null
  const departed: Cell = { label: w('departedAt'), value: x.departedAt }
  const kindOpen = blank && !d.kindChosen
  const journeyBox = box(
    [
      kindOpen
        ? row({
            label: t('patientTransfer.urgency'),
            html: circles(TRANSFER_KINDS.map((k) => t(`patientTransfer.urgencies.${k}`))),
            span: 4,
          })
        : '',
      ...(blank && !transport
        ? [
            row({
              label: w('transport'),
              html: circles(
                TRANSFER_TRANSPORTS.map((k) => t(`patientTransfer.transports.${k}`)),
                { other: t('patientTransfer.transports.other') },
              ),
              span: 4,
            }),
            row({ label: w('escort'), value: x.escort, span: 2 }, ambulance, departed),
          ]
        : [
            row(
              { label: w('transport'), value: transport },
              { label: w('escort'), value: x.escort },
              ambulance,
              departed,
            ),
          ]),
    ],
    { head: w('journey') },
  )

  // ---------------------------------------------------------------- reason and findings
  const reason = x.reason?.trim()
    ? `<p class="tr-reason">${escLines(x.reason)}</p>`
    : blank
      ? `<div class="tf-lines">${rule}${rule}</div>`
      : '<p class="tr-reason"></p>'
  // by hand: the eight vital signs the Ministry's form names, each with its space
  const vitalsToFill = blank
    ? `<div class="tf-vit">${[
        t('triage.vitals.temp'),
        t('triage.vitals.spo2'),
        t('triage.vitals.resp'),
        t('triage.vitals.pulse'),
        w('bp'),
        t('triage.vitals.weight'),
        t('triage.vitals.height'),
        t('triage.vitals.muac'),
      ]
        .map((name) => `<span class="w"><i>${esc(name)}</i>${fill}</span>`)
        .join('')}</div>`
    : ''
  const found = [
    li(w('findings'), listHtml(x.findings), 3),
    li(
      w('disability'),
      x.disability?.trim()
        ? esc(disabilityWords(t, x.disability) ?? '')
        : blank
          ? disabilityToTick(t)
          : '',
    ),
    li(w('vitals'), vitalsHtml(x.vitals) || vitalsToFill),
    li(w('tests'), listHtml(x.tests, { lead: true }), 3),
    li(w('diagnosis'), listHtml(x.diagnosis), 2),
    li(w('treatment'), listHtml(x.treatment, { ordered: true }), 3),
    li(
      w('condition'),
      x.condition
        ? esc(t(`patientTransfer.conditions.${x.condition}`))
        : blank
          ? circles(TRANSFER_CONDITIONS.map((c) => t(`patientTransfer.conditions.${c}`)))
          : '',
    ),
  ].join('')

  // ---------------------------------------------------------------- the special form's parts
  // 0261: the sections that hold an answer; by hand (0273): every part of the form
  const toFill = (fd: ExtraField): string => {
    const name = t(`transferForm.${form}.f.${fd.key}`)
    const said = extraWords(form, fd, x.extra?.[fd.key], t)
    const word = (o: string) => t(`transferForm.${form}.o.${fd.key}.${o}`, { defaultValue: o })
    const answers = (keys: string[]) => keys.map((k) => t(`transferForm.answers.${k}`))
    const unit = fd.unit ? ` ${esc(t(`transferForm.units.${fd.unit}`))}` : ''
    let wide = !!fd.wide
    let body: string
    if (said !== null) {
      body = escLines(said)
      wide = wide || said.length > 60
    } else if (fd.kind === 'ticks') {
      body = circles((fd.options ?? []).map(word), { square: true })
      wide = true
    } else if (fd.kind === 'choice') {
      body = circles((fd.options ?? []).map(word))
      wide = wide || (fd.options?.length ?? 0) > 3
    } else if (fd.kind === 'yn') body = circles(answers(['yes', 'no']))
    else if (fd.kind === 'ynu') body = circles(answers(['yes', 'no', 'unknown']))
    else if (fd.kind === 'area') {
      body = `${fill}<span class="tf-fill w"></span>`
      wide = true
    } else body = `${fill}${unit}`
    return `<p class="runin tf-bl${wide ? ' wide' : ''}"><span class="lbl">${esc(name)}:</span>${body}</p>`
  }
  const special = blank
    ? sectionsOf(form)
        .map(
          (s) =>
            `<section class="tr-sec"><h3>${esc(t(`transferForm.${form}.s.${s.id}`))}</h3><div class="tr-grid">${s.fields.map(toFill).join('')}</div></section>`,
        )
        .join('')
    : filledSections(form, x.extra, t)
        .map(
          (s) =>
            `<section class="tr-sec"><h3>${esc(s.title)}</h3><div class="tr-grid">${s.rows
              .map(
                (r) =>
                  `<p class="runin${r.wide ? ' wide' : ''}"><span class="lbl">${esc(r.label)}:</span>${escLines(r.value)}</p>`,
              )
              .join('')}</div></section>`,
        )
        .join('')

  // ---------------------------------------------------------------- the receiving facility's part
  const by = x.by
  const blankLine = (label: string) =>
    `<span><span class="k">${esc(label)}:</span><span class="ln"></span></span>`
  const outcomeWord = (o: string) => t(`patientTransfer.outcomes.${o}`)
  // the form's "Client name · Sex · Age": printed when known, else to write
  const client = [x.patient, sex, dob].filter(Boolean).join(' · ')
  const clientLine = client
    ? runInHtml(w('fbClient'), client)
    : `<div class="row three">${blankLine(dl.name)}${blankLine(dl.sex)}${blankLine(dl.dateOfBirth)}</div>`
  // its answer when the clinic has typed it in, else the blanks of the Ministry's form
  const f = x.feedback
  const back = f
    ? `<section class="tr-back"><h2>${esc(w('feedbackTitle'))}</h2>
${runInHtml(w('fbSeen'), f.seenOn ? docDate(f.seenOn) : null)}${runInHtml(w('fbDischarged'), f.dischargedOn ? docDate(f.dischargedOn) : null)}${runInHtml(w('fbDiagnosis'), f.diagnosis)}${runInHtml(w('fbTreatment'), f.treatment)}${runInHtml(w('fbOutcome'), f.outcome ? outcomeWord(f.outcome) : null)}
<h2 class="tr-h2">${esc(w('counterTitle'))}</h2>
${runInHtml(w('fbRecommendations'), f.recommendations)}${runInHtml(w('fbReferBack'), f.referBackTo)}${runInHtml(w('fbContact'), f.contact)}${runInHtml(w('fbProvider'), [f.provider, f.qualification].filter(Boolean).join(' · ') || null)}
<p>${esc(w('typedIn', { when: docDateTime(f.recordedAt), who: f.recordedBy ?? '' }))}</p></section>`
    : `<section class="tr-back"><h2>${esc(w('feedbackTitle'))}</h2><p>${esc(w('backLead'))}</p>
${clientLine}
<div class="row">${blankLine(w('fbSeen'))}${blankLine(w('fbDischarged'))}</div>
<div class="row"><span class="k">${esc(w('fbDiagnosis'))}:</span></div><span class="wide"></span>
<div class="row"><span class="k">${esc(w('fbTreatment'))}:</span></div><span class="wide"></span>
<div class="opts"><span class="k">${esc(w('fbOutcome'))}:</span>${FEEDBACK_OUTCOMES.map((o) => `<span class="opt"><span class="o"></span>${esc(outcomeWord(o))}</span>`).join('')}</div>
<h2 class="tr-h2">${esc(w('counterTitle'))}</h2>
<div class="row"><span class="k">${esc(w('fbRecommendations'))}:</span></div><span class="wide"></span><span class="wide"></span>
<div class="row">${blankLine(w('fbReferBack'))}${blankLine(w('fbContact'))}</div>
<div class="row">${blankLine(w('fbProvider'))}${blankLine(dl.qualification)}</div>
<div class="row">${blankLine(w('backDate'))}${blankLine(dl.phone)}</div>
<div class="row">${blankLine(w('backSignature'))}</div></section>`

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('number'), x.number || null],
        [dl.date, x.at ? docDate(x.at) : null],
        x.visitReference ? [w('visit'), x.visitReference] : null,
      ],
      badges: kindOpen
        ? null
        : chipHtml(t(`patientTransfer.urgencies.${x.urgency}`), URGENCY_TONE[x.urgency] ?? 'muted'),
    }),
    `<h2 class="tr-h">${esc(w('patientTitle'))}</h2>`,
    patientBox,
    allergies,
    `<h2 class="tr-h">${esc(w('toTitle'))}</h2>`,
    `<div class="tf-two">${fromBox}${toBox}</div>`,
    journeyBox,
    `<h2 class="tr-h">${esc(w('reasonTitle'))}</h2>`,
    reason,
    found
      ? `<h2 class="tr-h">${esc(w('findingsTitle'))}</h2><section class="tf-list">${found}</section>`
      : '',
    special ? `<h2 class="tr-h">${esc(t(`transferForm.doc.parts.${form}`))}</h2>${special}` : '',
    signatureHtml(
      [
        {
          heading: w('by'),
          name: by?.name ?? null,
          qualification: by
            ? by.specialty?.trim() || t(`staff.roles.${by.role}`, { defaultValue: by.role })
            : null,
          registrationNo: registrationText(by),
          // the form asks the provider's telephone: theirs, else the clinic's (by hand: to write)
          phone: x.byPhone?.trim() || (blank && !by ? null : d.clinic.phone || undefined),
          date: x.at ? docDateTime(x.at) : null,
        },
      ],
      dl,
      { stamp: true, clinicName: d.clinic.legalName },
    ),
    back,
  ].join('')

  return documentHtml({
    base: {
      page: 'a4',
      title,
      docNo: x.number || null,
      clinicName: d.clinic.legalName,
      printedBy: d.printedBy ?? null,
      printedAt,
      medical: true,
      identity: x.patient
        ? {
            name: x.patient,
            fileNo: x.fileNumber,
            dob: docDate(p.birthDate ?? null) || null,
          }
        : null,
      labels: dl,
      fonts: opts.fonts,
    },
    css: TRANSFER_CSS,
    body,
    lang,
    autoPrint: opts.autoPrint,
    kind: 'medicalReport',
  })
}
