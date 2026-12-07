/**
 * The typefaces a printed paper may wear (0253, Frank: "the receipt has its standard font family,
 * protect it; and the font family of documents may be changed in settings"). Two choices, kept in
 * the clinic's settings (`print.fonts`): one for the documents (reports, prescriptions, results,
 * letters) and one for the receipts and medicine labels. DM Sans and Source Sans 3 travel with the
 * website; Arial and Times New Roman are the computer's own.
 *
 * This file holds only the choice (no font file, no CSS), so the settings can set it without
 * loading the documents' code; lib/doc-style.ts draws with it.
 */
export const PRINT_FONTS = ['dm-sans', 'source-sans', 'arial', 'times'] as const
export type PrintFont = (typeof PRINT_FONTS)[number]
export interface PrintFontChoice {
  documents: PrintFont
  receipts: PrintFont
}

/** Documents in the look of the screens; receipts and labels in the typeface they always had. */
export const DEFAULT_PRINT_FONTS: PrintFontChoice = {
  documents: 'dm-sans',
  receipts: 'source-sans',
}

/** The name of a typeface as people know it. */
export const PRINT_FONT_NAMES: Record<PrintFont, string> = {
  'dm-sans': 'DM Sans',
  'source-sans': 'Source Sans 3',
  arial: 'Arial',
  times: 'Times New Roman',
}

const isPrintFont = (v: unknown): v is PrintFont => PRINT_FONTS.includes(v as PrintFont)

/** A stored choice read safely: anything unknown falls back to the default. */
export function readPrintFonts(v: unknown): PrintFontChoice {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return {
    documents: isPrintFont(o.documents) ? o.documents : DEFAULT_PRINT_FONTS.documents,
    receipts: isPrintFont(o.receipts) ? o.receipts : DEFAULT_PRINT_FONTS.receipts,
  }
}

// the clinic's choice, set when the staff settings are read (lib/api/settings.ts): every builder
// goes through `documentHtml`, so none of them carries it
let chosen: PrintFontChoice = { ...DEFAULT_PRINT_FONTS }
export function setPrintFonts(c: unknown): void {
  chosen = readPrintFonts(c)
}
export const currentPrintFonts = (): PrintFontChoice => ({ ...chosen })
