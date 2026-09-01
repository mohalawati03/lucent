import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The cheque register mid-load — the shape of the table that is arriving, not a
 * grey approximation of it.
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known, and naming the
 * columns while the rows come is the difference between "something is happening"
 * and "something is happening to my cheques". Only the cells pulse.
 *
 * The alerts band and the filter bar are drawn at the heights they occupy, in
 * that order, for the same reason: this is the most-opened screen in the app, so
 * nothing on it should move once it has arrived.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, so the whole route would get the workspace's generic skeleton and this
 * file would never appear. `useTranslations` reads the same messages without
 * awaiting, which is why every other loading.tsx in the app is sync too.
 */
export default function Loading() {
  const t = useTranslations("property.cheques")

  const columns = [
    { width: "2.75rem", bar: "w-5" },
    { width: "6rem", bar: "w-12" },
    { width: "9rem", bar: "w-20" },
    { width: "8.75rem", bar: "w-20", align: "end" as const },
    { width: "7rem", bar: "w-16" },
    { bar: "w-28" },
    { width: "5rem", bar: "w-10" },
    { width: "11.75rem", bar: "w-28" },
    { width: "3rem", bar: "w-4", align: "end" as const },
  ]

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeaderSkeleton withTitle={false} withAction />

      {/* The alerts band, at its real shape: a caption, three porcelain pills on
          the warm page, and the note under them. No box — the band lost its
          border when it moved onto the dashboard's language, and a skeleton that
          still draws one is a frame that vanishes the moment the data lands. */}
      <div className="mb-3 flex flex-col gap-2" aria-hidden>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-4 w-28 rounded-md" />
          <Skeleton className="h-8 w-28 rounded-[var(--radius-pill)]" />
          <Skeleton className="h-8 w-32 rounded-[var(--radius-pill)]" />
          <Skeleton className="h-8 w-36 rounded-[var(--radius-pill)]" />
        </div>
        <Skeleton className="h-4 w-[34rem] max-w-full rounded-md" />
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
            {/* The selection column is drawn, not mounted: the skeleton table is
                aria-hidden, and a real checkbox inside it would be a focusable
                control a screen reader has been told is not there. */}
            <TableHead className="w-11">
              <Skeleton className="size-5 rounded-sm" />
            </TableHead>
            <TableHead>{t("cols.number")}</TableHead>
            <TableHead>{t("cols.due")}</TableHead>
            <TableHead money>{t("cols.amount")}</TableHead>
            <TableHead>{t("cols.status")}</TableHead>
            <TableHead>{t("cols.tenant")}</TableHead>
            <TableHead>{t("cols.unit")}</TableHead>
            <TableHead>{t("cols.bank")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
