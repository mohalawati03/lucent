"use client"

import { useTransition } from "react"
import { DownloadIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import type { Locale } from "@/i18n/config"
import { Button } from "@/components/ui/button"
import { downloadXlsx } from "@/components/property/download"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
import { exportReportExcel } from "@/lib/reports/actions"
import type { RawFilters } from "@/lib/reports/definitions"

/**
 * The per-report export controls (§8.9): Excel through the server action (the
 * work stays on the server, §13, and the role is re-checked underneath), and PDF
 * as a real, openable URL on the office letterhead. The PDF is offered in either
 * language so the office can hand an owner a copy in the language they read —
 * through the options popover's own LANGUAGE row now, not the second grey link
 * this file used to pass as `secondary`. That link was this app's only language
 * affordance and it existed on exactly two surfaces; the row exists on every
 * download. The popover carries orientation and paper size as before,
 * defaulting to the reports' own landscape A4, and writes all three onto the
 * href — including over the `lang` baked in below.
 */

export const ReportExports = ({
  reportKey,
  filters,
  locale,
}: {
  reportKey: string
  filters: RawFilters
  locale: Locale
}) => {
  const t = useTranslations("property.reports")
  const [pending, startTransition] = useTransition()

  const pdfHref = (lang: Locale) => {
    const qs = new URLSearchParams()
    qs.set("report", reportKey)
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v)
    qs.set("lang", lang)
    return `/reports/pdf?${qs.toString()}`
  }

  const runExcel = () =>
    startTransition(async () => {
      try {
        const file = await exportReportExcel(reportKey, filters)
        downloadXlsx(file.fileName, file.base64)
      } catch {
        toast.error(t("exports.failed"))
      }
    })

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" onClick={runExcel} disabled={pending}>
        <DownloadIcon aria-hidden />
        {pending ? t("exports.preparing") : t("exports.excel")}
      </Button>
      <PdfOptionsButton
        kind="report"
        size="sm"
        defaultOrientation="landscape"
        /* A report is the office reading its own figures, so it opens in the
           language the office is reading in — which is what the route falls
           back to anyway. The row is there for the copy that leaves the
           building. */
        defaultLang={locale}
        primary={{ href: pdfHref(locale), label: t("exports.pdf") }}
      />
    </div>
  )
}
