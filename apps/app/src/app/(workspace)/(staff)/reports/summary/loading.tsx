import { useTranslations } from "next-intl"
import Link from "next/link"
import { ArrowLeftIcon } from "lucide-react"

import { SummaryReportSkeleton } from "@/components/property/reports/overview/summary-parts"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The summary route mid-load (§18, tightened for founder note 36; reshaped
 * with note 37): the page's own letterhead to the measure. The BACK LINK and
 * the TITLE and CONTEXT LINE are real — the reader just clicked the card that
 * names them, the link navigates even mid-stream, and a grey bar where a known
 * word belongs un-answers an answered question — drawn in the page's exact
 * dress (record-page back link, PageHeader's heading xl over the muted
 * description, the ledger rule lit). The one thing that pulses in the header
 * is the single quiet "Print / Save PDF" pill at its true size: Button `sm`,
 * h-9, pill-round. Then the REPORT's own resting shapes — the headline planes
 * over the chapter cards at their real heights (note 27 made this route the
 * whole document, so the fallback grew with it), rather than the landing
 * band's three rows, which would have settled into a different page.
 * SYNCHRONOUS, deliberately — see the note in tenants/loading.tsx.
 */
export default function Loading() {
  const t = useTranslations("property.reports")

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-3">
      <Link
        href="/reports"
        className="no-print -ms-1 inline-flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-2xs text-tertiary-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none pointer-coarse:min-h-11"
      >
        <ArrowLeftIcon className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden />
        {t("hub.back")}
      </Link>

      <div>
        <header className="flex flex-col gap-3 pb-4">
          {/* items-start: PageHeader's own alignment for a visible-title band. */}
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="heading break-words text-xl">{t("hub.summary.title")}</h1>
              <p className="pt-1 text-sm text-muted-foreground">{t("hub.summary.body")}</p>
            </div>
            <Skeleton aria-hidden className="h-9 w-36 rounded-pill" />
          </div>
          <hr className="ledger-rule" />
        </header>
        <SummaryReportSkeleton />
      </div>
    </div>
  )
}
