import { getTranslations } from "next-intl/server"

import type { Locale } from "@/i18n/config"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
import { resolveLocale } from "@/i18n/locale"

/**
 * The summary report's export control (founder note 66: "printable papers").
 * The tabular reports offer Excel + PDF through ReportExports; the summary is
 * charts, so the sheet has nothing honest to carry and only the PDF is
 * offered — the same options popover (language, orientation, paper), pointing
 * at the summary's own PDF route. Portrait A4 is the default: these are pages
 * of charts read top-to-bottom, not a wide ledger.
 *
 * The second grey "PDF in Arabic" link this file used to pass as `secondary`
 * is gone: language is a proper row in the popover now, on every download in
 * the app rather than on the two report surfaces that happened to have it.
 *
 * A server component (labels via getTranslations) composing the shared client
 * popover; it renders on the reports landing AND on /reports/summary, so the
 * default view and the bookmarked route print the same paper.
 */

export const SummaryExports = async () => {
  const [t, locale] = await Promise.all([
    getTranslations("property.reports"),
    resolveLocale(),
  ])
  const href = (lang: Locale) => `/reports/summary/pdf?lang=${lang}`

  return (
    /* ONE QUIET ACTION (founder note 39): the summary view carries a single
       "Print / Save PDF" control — named for what the reader is doing rather
       than for the file format — in the outline pill's quiet dress. The
       options popover behind it (language, orientation, paper) holds
       everything; the page itself shows exactly one action. */
    <PdfOptionsButton
      kind="report-summary"
      size="sm"
      defaultOrientation="portrait"
      defaultLang={locale}
      primary={{ href: href(locale), label: t("exports.printSave") }}
    />
  )
}
