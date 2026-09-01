import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The units list mid-load — the shape of the table that is arriving, not a grey
 * approximation of it (§7.3).
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known, and naming the
 * columns while the rows come is the difference between "something is happening"
 * and "something is happening to my units". Only the cells pulse.
 *
 * The filter bar is drawn as its two bands (controls, then the count line) at
 * the heights the real bar occupies, for the same reason.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it — measured live, an `await getTranslations()` here handed the whole route
 * to the workspace's generic skeleton (KPI cards and all) and this file never
 * appeared at all. `useTranslations` reads the same messages without awaiting,
 * which is why every other loading.tsx in the app is sync too.
 */
export default function Loading() {
  const t = useTranslations("property.units")

  const columns = [
    { width: "2.75rem", bar: "w-5" },
    { width: "6rem", bar: "w-10" },
    { width: "10rem", bar: "w-24" },
    { width: "9rem", bar: "w-20" },
    { bar: "w-32" },
    { width: "8rem", bar: "w-20", align: "end" as const },
    { width: "5rem", bar: "w-8" },
    { width: "6rem", bar: "w-14" },
    { width: "5.5rem", bar: "w-12", align: "end" as const },
    { width: "3rem", bar: "w-4", align: "end" as const },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeaderSkeleton withTitle={false} withAction />

      <div className="flex flex-col gap-3 pb-4" aria-hidden>
        {/* The toolbar at its TRUE shapes (note 36): the compact search pill
            first (this list reads ?q= — at rest it is the w-44 pill, full
            width under sm), then the inline-end cluster exactly as FilterBar
            seats it — the saved-views pill this list alone carries, funnel
            and sort as 44px icon pills, and the view switcher pill. */}
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-11 w-full max-w-64 rounded-pill sm:w-44" />
          <div className="ms-auto flex items-center gap-2">
            <Skeleton className="h-11 w-28 rounded-pill" />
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
        minWidth="63rem"
        heads={
          <>
            {/* The selection column is drawn, not mounted: the skeleton table
                is aria-hidden, and a real checkbox inside it would be a
                focusable control a screen reader has been told is not there. */}
            <TableHead className="w-11">
              <Skeleton className="size-5 rounded-sm" />
            </TableHead>
            <TableHead>{t("columns.number")}</TableHead>
            <TableHead>{t("columns.building")}</TableHead>
            <TableHead>{t("columns.status")}</TableHead>
            <TableHead>{t("columns.tenant")}</TableHead>
            <TableHead money>{t("columns.rent")}</TableHead>
            <TableHead numeric>{t("columns.floor")}</TableHead>
            <TableHead>{t("columns.type")}</TableHead>
            <TableHead numeric align="end">
              {t("columns.area")}
            </TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
