import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The tenants list mid-load — the shape of the table that is arriving, not a
 * grey approximation of it (§7.3).
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands,
 * and the HEADINGS are real: they are not loading, they are known, and naming
 * the columns while the rows come is the difference between "something is
 * happening" and "something is happening to my tenants". Only the cells pulse.
 *
 * The filter bar is drawn as its two bands (controls, then the count line) at
 * the heights the real bar occupies, for the same reason.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, handing the whole route to the workspace's generic skeleton — which is
 * why every loading.tsx in the app reads its messages with `useTranslations`.
 */
export default function Loading() {
  const t = useTranslations("property.tenants")

  const columns = [
    { bar: "w-40" },
    { width: "9rem", bar: "w-20" },
    { width: "6rem", bar: "w-10" },
    { width: "11.5rem", bar: "w-24" },
    { width: "9.5rem", bar: "w-28" },
    { width: "8rem", bar: "w-16" },
    { width: "3rem", bar: "w-4", align: "end" as const },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeaderSkeleton withTitle={false} withAction />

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
        minWidth="62rem"
        heads={
          <>
            <TableHead>{t("cols.name")}</TableHead>
            <TableHead>{t("cols.tenancy")}</TableHead>
            <TableHead numeric>{t("cols.unit")}</TableHead>
            <TableHead>{t("cols.building")}</TableHead>
            <TableHead>{t("cols.phone")}</TableHead>
            <TableHead>{t("cols.nationality")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
