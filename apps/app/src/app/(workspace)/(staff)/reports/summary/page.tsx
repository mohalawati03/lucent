import type { Metadata } from "next"
import { Suspense } from "react"
import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { SummaryReport } from "@/components/property/reports/summary-report"
import { SummaryReportSkeleton } from "@/components/property/reports/overview/summary-parts"
import { SummaryExports } from "@/components/property/reports/summary-exports"
import { PageHeader } from "@/components/shared/page-header"
import { requireProductRole } from "@/lib/auth"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.reports")
  return { title: t("hub.summary.title") }
}

/**
 * THE SUMMARY REPORT'S OWN ROUTE (founder notes 66, 37 and now 27).
 *
 * Note 66 gave the picker's summary option a route of its own; note 37 asked
 * that route to wear a real report page's letterhead. Note 27 is the founder
 * comparing the PRINTED summary against this screen and finding the paper the
 * fuller document: "you see the full content of the summary report page when in
 * print mode? that IS what should be displayed in the summary page when
 * clicked (similar to the other reports)".
 *
 * He is right, and the fix is not in this file: the route used to render the
 * LANDING's glance band, which is a preview by design. It now renders
 * <SummaryReport /> — the whole document, chapter for chapter with the PDF,
 * every chart backed by its numbers on screen in the reports' ledger dress.
 * This file keeps only what a destination owes its doorway:
 *
 *   - a BACK LINK above the header, in the record pages' exact quiet dress
 *     (tertiary 2xs, the arrow turned over under RTL), pointing at the picker
 *     it was opened from;
 *   - the PageHeader with the report's title AND its context line — the same
 *     title-over-description letterhead ReportPage prints — so the page names
 *     itself as the summary report rather than echoing the landing;
 *   - the print action (the summary's own PDF on the org letterhead, both
 *     languages inside the options popover) at the header's inline end,
 *     exactly where every other report keeps its exports.
 *
 * Same gate, same reads as before: manager+ before anything renders
 * (financial, §2), and every read inside the report runs under the caller's
 * session client, so RLS stays the boundary underneath. The body streams under
 * <Suspense> so the letterhead paints immediately (§13).
 */
export default async function SummaryReportPage() {
  await requireProductRole("property", "manager")
  const t = await getTranslations("property.reports")

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-3">
      {/* no-print: on paper the reader is holding the report, not navigating
          to it — the record pages' rule, restated for the same reason. */}
      <Link
        href="/reports"
        className="no-print -ms-1 inline-flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-2xs text-tertiary-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none pointer-coarse:min-h-11"
      >
        {/* An arrow is a shape, and a shape cannot be flipped by a logical
            property: it is turned over under RTL, like every other
            directional glyph in the app. */}
        <ArrowLeftIcon className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden />
        {t("hub.back")}
      </Link>

      <div>
        <PageHeader
          title={t("hub.summary.title")}
          description={t("hub.summary.body")}
          actions={<SummaryExports />}
        />
        <Suspense fallback={<SummaryReportSkeleton />}>
          <SummaryReport />
        </Suspense>
      </div>
    </div>
  )
}
