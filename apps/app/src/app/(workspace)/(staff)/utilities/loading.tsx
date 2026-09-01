import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The utility bills list mid-load — the shape of the table that is arriving, not
 * a grey approximation of it. This route had no loading state at all before:
 * a slow read left the previous page on screen with nothing to say it was
 * being replaced.
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known. Only the cells
 * pulse.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, which hands the whole route to the workspace's generic skeleton.
 * `useTranslations` reads the same messages without awaiting.
 */
export default function Loading() {
  const t = useTranslations("property.utilities")

  const columns = [
    { width: "6.5rem", bar: "w-16" },
    { width: "10.5rem", bar: "w-28" },
    { bar: "w-40" },
    { width: "7.5rem", bar: "w-10", align: "end" as const },
    { width: "8rem", bar: "w-20", align: "end" as const },
    { width: "7.5rem", bar: "w-16" },
    { width: "8.5rem", bar: "w-20" },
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
        minWidth="64rem"
        heads={
          <>
            <TableHead>{t("columns.type")}</TableHead>
            <TableHead>{t("columns.unit")}</TableHead>
            <TableHead>{t("columns.period")}</TableHead>
            <TableHead numeric align="end">
              {t("columns.consumption")}
            </TableHead>
            <TableHead money>{t("columns.amount")}</TableHead>
            <TableHead>{t("columns.status")}</TableHead>
            <TableHead numeric>{t("columns.due")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
