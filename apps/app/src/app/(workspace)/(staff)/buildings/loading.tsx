import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The buildings list mid-load — the shape of the table that is arriving, not a
 * grey approximation of it.
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known, and naming the
 * columns while the rows come is the difference between "something is happening"
 * and "something is happening to my buildings". Only the cells pulse.
 *
 * The filter bar is drawn as its two bands (controls, then the count line) at
 * the heights the real bar occupies, for the same reason.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, which hands the whole route to the workspace's generic skeleton.
 * `useTranslations` reads the same messages without awaiting.
 */
export default function Loading() {
  const t = useTranslations("property.buildings")

  const columns = [
    { bar: "w-40" },
    { width: "13rem", bar: "w-28" },
    { width: "5.5rem", bar: "w-8", align: "end" as const },
    { width: "7.5rem", bar: "w-12", align: "end" as const },
    { width: "14rem", bar: "w-32" },
    { width: "3rem", bar: "w-4", align: "end" as const },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeaderSkeleton withTitle={false} withAction />

      <div className="flex flex-col gap-3 pb-4" aria-hidden>
        {/* The toolbar at its TRUE shapes (note 36): this list's FilterBar
            seats everything at the inline end — funnel and sort as 44px icon
            pills, then the view switcher pill — and the h-8 grey blocks this
            band used to draw landed 12px shorter than the controls replacing
            them. */}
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
        rows={8}
        label={t("title")}
        minWidth="52rem"
        heads={
          <>
            <TableHead>{t("columns.name")}</TableHead>
            <TableHead>{t("columns.location")}</TableHead>
            <TableHead numeric align="end">
              {t("columns.units")}
            </TableHead>
            <TableHead numeric align="end">
              {t("columns.occupancy")}
            </TableHead>
            <TableHead>{t("columns.owners")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
