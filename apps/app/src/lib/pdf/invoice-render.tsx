import type { Locale } from "@/i18n/config"

import { registerPdfFonts } from "./fonts"
import { InvoiceDocument } from "./invoice"
import type { InvoicePdfBranding, InvoicePdfData } from "./invoice-data"
import type { InvoicePdfStrings } from "./invoice-strings"

/**
 * Render the Lucent subscription invoice to a PDF byte buffer.
 *
 * @react-pdf/renderer is imported dynamically so the ~500KB renderer and its
 * embedded fonts never enter a page bundle (§13: PDF generation must not appear
 * in the initial bundle); this module is only pulled in by the invoice route and
 * the invoice-email cron, both of which run on the Node runtime. Same shape as
 * renderReceiptPdf / renderTenancyContractPdf.
 */
export const renderInvoicePdf = async (input: {
  locale: Locale
  strings: InvoicePdfStrings
  data: InvoicePdfData
  branding: InvoicePdfBranding
}): Promise<Uint8Array> => {
  const { renderToBuffer } = await import("@react-pdf/renderer")
  registerPdfFonts()

  const buffer = await renderToBuffer(
    <InvoiceDocument
      locale={input.locale}
      strings={input.strings}
      data={input.data}
      branding={input.branding}
    />
  )

  return new Uint8Array(buffer)
}
