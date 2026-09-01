import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The expenses list mid-load — the shape of the table that is arriving, not a
 * grey approximation of it (§7.3).
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known, and naming the
 * columns while the rows come is the difference between "something is happening"
 * and "something is happening to my expenses". Only the cells pulse.
 *
 * The totals band and the filter bar are drawn at the heights the real ones
 * occupy, for the same reason.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, so the route gets the workspace's generic skeleton instead of this one.
 * `useTranslations` reads the same messages without awaiting, which is why every
 * other loading.tsx in the app is sync too.
 */
export default function Loading() {
  const t = useTranslations("property.expenses")

  const columns = [
    { width: "7.5rem", bar: "w-20" },
    { width: "9.5rem", bar: "w-24" },
    { width: "8rem", bar: "w-20", align: "end" as const },
    { width: "8rem", bar: "w-24" },
    { width: "8.5rem", bar: "w-10" },
    { bar: "w-32" },
    { width: "7rem", bar: "w-4", align: "center" as const },
    { width: "5rem", bar: "w-4", align: "center" as const },
    { width: "3rem", bar: "w-4", align: "end" as const },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeaderSkeleton withTitle={false} withAction />

      {/* The totals band, at its real shape: one porcelain pill per figure on
          the warm page, not a full-width bordered strip. A skeleton that draws
          the retired shape re-lays the page out the moment the figures land. */}
      <div className="mb-3 flex flex-wrap items-center gap-3" aria-hidden>
        <Skeleton className="h-16 w-32 rounded-[var(--radius-pill)]" />
        <Skeleton className="h-16 w-52 rounded-[var(--radius-pill)]" />
        <Skeleton className="h-16 w-56 rounded-[var(--radius-pill)]" />
      </div>

      <div className="flex flex-col gap-3 pb-4" aria-hidden>
        {/* The toolbar at its TRUE shapes (note 36): funnel and sort as 44px
            icon pills and the view switcher pill, all at the inline end where
            FilterBar seats them — not the row of h-8 select rectangles this
            band used to promise. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="ms-auto flex items-center gap-2">
            <Skeleton className="size-11 rounded-pill" />
            <Skeleton className="size-11 rounded-pill" />
            <Skeleton className="h-11 w-44 rounded-pill" />
          </div>
        </div>
        {/* the count line ("Showing X of Y"): one text-sm line, at the end */}
        <div className="flex h-5 items-center">
          <Skeleton className="ms-auto h-4 w-40 rounded-md" />
        </div>
      </div>

      <TableSkeleton
        surface="plane"
        columns={columns}
        rows={10}
        label={t("title")}
        minWidth="66rem"
        heads={
          <>
            <TableHead>{t("cols.date")}</TableHead>
            <TableHead>{t("cols.category")}</TableHead>
            <TableHead money>{t("cols.amount")}</TableHead>
            <TableHead>{t("cols.building")}</TableHead>
            <TableHead>{t("cols.unit")}</TableHead>
            <TableHead>{t("cols.vendor")}</TableHead>
            <TableHead align="center">{t("cols.billable")}</TableHead>
            <TableHead align="center">{t("cols.invoice")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
