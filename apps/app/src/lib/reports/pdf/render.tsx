import type { Locale } from "@/i18n/config"

import { registerPdfFonts } from "@/lib/pdf/fonts"
import type { PdfPageOptions } from "@/lib/pdf/page-options"
import type { ReportBranding } from "../branding"
import type { ReportModel } from "../model"
import type { ReportStrings } from "../strings"
import { ReportDocument } from "./document"

/**
 * Render a report to a PDF byte buffer. @react-pdf/renderer is imported
 * dynamically so the ~500KB renderer and its embedded Arabic font never enter a
 * page bundle (§13); this module is only pulled in by the Node-runtime report
 * PDF route. Same shape as the receipt and owner-statement renderers.
 */
export const renderReportPdf = async (input: {
  locale: Locale
  model: ReportModel
  branding: ReportBranding
  strings: ReportStrings
  /** Reader-chosen paper/orientation (phase 5, B); landscape A4 when absent. */
  page?: PdfPageOptions
}): Promise<Uint8Array> => {
  const { renderToBuffer } = await import("@react-pdf/renderer")
  registerPdfFonts()

  const buffer = await renderToBuffer(
    <ReportDocument
      locale={input.locale}
      model={input.model}
      branding={input.branding}
      strings={input.strings}
      page={input.page}
    />
  )

  return new Uint8Array(buffer)
}
