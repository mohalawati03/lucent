import "server-only"

import type { Locale } from "@/i18n/config"
import { registerPdfFonts } from "@/lib/pdf/fonts"
import type { PdfPageOptions } from "@/lib/pdf/page-options"
import type { ReportBranding } from "@/lib/reports/branding"
import type { ReportStrings } from "@/lib/reports/strings"

import { SummaryReportDocument, type SummaryPdfModel } from "./summary-document"

/**
 * Render the summary report to a PDF byte buffer. Exactly the shape of the
 * tabular reports' renderReportPdf: @react-pdf/renderer is imported
 * dynamically so the ~500KB renderer and its embedded Arabic font never enter
 * a page bundle (§13) — this module is only pulled in by the Node-runtime
 * summary PDF route.
 */
export const renderSummaryPdf = async (input: {
  locale: Locale
  model: SummaryPdfModel
  branding: ReportBranding
  strings: ReportStrings
  page?: PdfPageOptions
}): Promise<Uint8Array> => {
  const { renderToBuffer } = await import("@react-pdf/renderer")
  registerPdfFonts()

  const buffer = await renderToBuffer(
    <SummaryReportDocument
      locale={input.locale}
      model={input.model}
      branding={input.branding}
      strings={input.strings}
      page={input.page}
    />
  )

  return new Uint8Array(buffer)
}
