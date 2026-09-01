import type { Locale } from "@/i18n/config"

import { registerPdfFonts } from "./fonts"
import type { PdfPageOptions } from "./page-options"
import { ReceiptDocument } from "./receipt"
import type { ReceiptPdfBranding, ReceiptPdfData } from "./receipt-data"
import type { ReceiptPdfStrings } from "./receipt-strings"

/**
 * Render the payment receipt to a PDF byte buffer.
 *
 * @react-pdf/renderer is imported dynamically so the ~500KB renderer and its
 * embedded fonts never enter a page bundle (§13: PDF generation must not appear
 * in the initial bundle); this module is only pulled in by the receipt route,
 * which runs on the Node runtime. Same shape as renderTenancyContractPdf.
 */
export const renderReceiptPdf = async (input: {
  locale: Locale
  strings: ReceiptPdfStrings
  data: ReceiptPdfData
  branding: ReceiptPdfBranding
  /** Reader-chosen paper/orientation (phase 5, B); portrait A4 when absent. */
  page?: PdfPageOptions
}): Promise<Uint8Array> => {
  const { renderToBuffer } = await import("@react-pdf/renderer")
  registerPdfFonts()

  const buffer = await renderToBuffer(
    <ReceiptDocument
      locale={input.locale}
      strings={input.strings}
      data={input.data}
      branding={input.branding}
      page={input.page}
    />
  )

  return new Uint8Array(buffer)
}
