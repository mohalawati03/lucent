import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The contracts list mid-load — the shape of the table that is arriving, not a
 * grey approximation of it.
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known, and naming the
 * columns while the rows come is the difference between "something is happening"
 * and "something is happening to my contracts". Only the cells pulse.
 *
 * The filter bar is drawn as its two bands (controls, then the count line) at
 * the heights the real bar occupies, for the same reason.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, so the whole route would get the workspace's generic skeleton and this
 * file would never appear. `useTranslations` reads the same messages without
 * awaiting, which is why every other loading.tsx in the app is sync too.
 *
 * It draws the MANAGER's table (rent and balance present). A staff session sees
 * two columns fewer once the rows land; drawing the wider shape for everyone is
 * the same trade the record pages make, and it is the common case in an office
 * where the people opening this list are the ones who may see money.
 */
export default function Loading() {
  const t = useTranslations("property.contracts")

  const columns = [
    { width: "8.25rem", bar: "w-20" },
    { width: "10.5rem", bar: "w-24" },
    { bar: "w-32" },
    { width: "7.5rem", bar: "w-16" },
    { width: "8rem", bar: "w-20" },
    { width: "8rem", bar: "w-16", align: "end" as const },
    { width: "8rem", bar: "w-12", align: "end" as const },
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
        minWidth="65rem"
        heads={
          <>
            <TableHead>{t("cols.number")}</TableHead>
            <TableHead>{t("cols.unit")}</TableHead>
            <TableHead>{t("cols.tenant")}</TableHead>
            <TableHead>{t("cols.status")}</TableHead>
            <TableHead>{t("cols.end")}</TableHead>
            <TableHead money>{t("cols.rent")}</TableHead>
            <TableHead money>{t("cols.balance")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
