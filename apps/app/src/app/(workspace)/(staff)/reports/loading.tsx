import { useTranslations } from "next-intl"

import { ReportsSummarySkeleton } from "@/components/property/reports/overview/overview-band"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Reports landing mid-load (§18, tightened for founder note 36): the page's
 * own shape at its own measures. The TITLE and SUBTITLE are real — they are
 * not loading, they are known, and PageHeader will draw exactly these words
 * in exactly this type (heading xl, pt-1 description) — with the ledger rule
 * kept lit. The one pulsing thing in the header is the summary's single
 * "Print / Save PDF" pill at its true size (Button `sm`: h-9, pill-round).
 * Then the summary band's three rows, then the picker: the flagship summary
 * card spanning the full first row (note 65) and six tiles beneath, each at
 * the picker's exact card geometry — p-5, rounded-card, the size-10 icon
 * circle, a text-lg title line (h-7 box), text-sm body lines. The shared
 * CardGridSkeleton is not used here because this grid mirrors those measures
 * to the pixel.
 */
export default function Loading() {
  const t = useTranslations("property.reports")

  return (
    <div className="mx-auto w-full max-w-7xl">
      <header className="flex flex-col gap-3 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="heading break-words text-xl">{t("title")}</h1>
            <p className="pt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          <Skeleton aria-hidden className="h-9 w-36 rounded-pill" />
        </div>
        <hr className="ledger-rule" />
      </header>

      <ReportsSummarySkeleton />

      <div className="mt-6" aria-hidden>
        {/* the picker heading: one 2xs line inside its px-1 pb-3 band */}
        <div className="flex h-4 items-center px-1">
          <Skeleton className="h-3 w-24" />
        </div>
        <div className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-2 rounded-card bg-card p-5 sm:flex-row sm:items-center sm:gap-4 lg:col-span-3 sm:col-span-2">
            <Skeleton className="size-10 shrink-0 rounded-circle" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {/* title line: text-lg = 28px box holding the bar */}
              <div className="flex h-7 items-center">
                <Skeleton className="h-4 w-40 max-w-full" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton className="h-3.5 w-80 max-w-full" />
              </div>
            </div>
          </div>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex flex-col gap-2 rounded-card bg-card p-5">
              <Skeleton className="size-10 rounded-circle" />
              <div className="flex h-7 items-center">
                <Skeleton className="h-4 w-28" />
              </div>
              <div className="flex flex-col gap-1">
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
