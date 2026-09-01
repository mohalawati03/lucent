import type { Locale } from "@/i18n/config"

import { registerPdfFonts } from "./fonts"
import { OwnerStatementDocument } from "./owner-statement"
import type { OwnerStatementBranding, OwnerStatementData } from "./owner-statement-data"
import type { OwnerStatementStrings } from "./owner-statement-strings"
import type { PdfPageOptions } from "./page-options"

/**
 * Render the owner statement to a PDF byte buffer.
 *
 * @react-pdf/renderer is imported dynamically so the ~500KB renderer and its
 * embedded fonts never enter a page bundle (§13: PDF generation must not appear
 * in the initial bundle); this module is only pulled in by the statement route,
 * which runs on the Node runtime. Same shape as renderReceiptPdf.
 */
export const renderOwnerStatementPdf = async (input: {
  locale: Locale
  strings: OwnerStatementStrings
  data: OwnerStatementData
  branding: OwnerStatementBranding
  /** Reader-chosen paper/orientation (phase 5, B); portrait A4 when absent. */
  page?: PdfPageOptions
}): Promise<Uint8Array> => {
  const { renderToBuffer } = await import("@react-pdf/renderer")
  registerPdfFonts()

  const buffer = await renderToBuffer(
    <OwnerStatementDocument
      locale={input.locale}
      strings={input.strings}
      data={input.data}
      branding={input.branding}
      page={input.page}
    />
  )

  return new Uint8Array(buffer)
}
