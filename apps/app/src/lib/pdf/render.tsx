import type { Locale } from "@/i18n/config"

import { registerPdfFonts } from "./fonts"
import { TenancyContractDocument } from "./tenancy-contract"
import type { ContractPdfBranding, ContractPdfData } from "./contract-data"
import type { PdfPageOptions } from "./page-options"
import type { ContractPdfStrings } from "./strings"

/**
 * Render the tenancy contract to a PDF byte buffer.
 *
 * @react-pdf/renderer is imported dynamically so the ~500KB renderer and its
 * embedded fonts never enter a page bundle (§13: PDF generation must not appear
 * in the initial bundle); this module is only pulled in by the PDF route, which
 * runs on the Node runtime.
 */
export const renderTenancyContractPdf = async (input: {
  locale: Locale
  strings: ContractPdfStrings
  data: ContractPdfData
  branding: ContractPdfBranding
  /** Reader-chosen paper/orientation (phase 5, B); portrait A4 when absent. */
  page?: PdfPageOptions
}): Promise<Uint8Array> => {
  const { renderToBuffer } = await import("@react-pdf/renderer")
  registerPdfFonts()

  const buffer = await renderToBuffer(
    <TenancyContractDocument
      locale={input.locale}
      strings={input.strings}
      data={input.data}
      branding={input.branding}
      page={input.page}
    />
  )

  return new Uint8Array(buffer)
}
