import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The owners list mid-load — the shape of the table that is arriving, not a
 * grey approximation of it (§7.3). The route had no loading state at all before
 * this, so a slow read left the workspace shell with an empty content column.
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands,
 * and the HEADINGS are real: they are known, not loading. Only the cells pulse.
 *
 * SYNCHRONOUS, deliberately — see the note in tenants/loading.tsx.
 */
export default function Loading() {
  const t = useTranslations("property.owners")

  const columns = [
    { bar: "w-40" },
    { width: "9rem", bar: "w-20" },
    { width: "18rem", bar: "w-48" },
    { width: "9.5rem", bar: "w-28" },
    { width: "10rem", bar: "w-12", align: "end" as const },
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
        rows={9}
        label={t("title")}
        minWidth="60rem"
        heads={
          <>
            <TableHead>{t("cols.name")}</TableHead>
            <TableHead>{t("cols.portal")}</TableHead>
            <TableHead>{t("cols.buildings")}</TableHead>
            <TableHead>{t("cols.phone")}</TableHead>
            <TableHead money>{t("cols.fee")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
