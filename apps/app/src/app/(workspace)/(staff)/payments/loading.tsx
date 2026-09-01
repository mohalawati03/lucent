import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The payments list mid-load — the shape of the table that is arriving, not a
 * grey approximation of it (§7.3).
 *
 * The COLUMN WIDTHS are the page's own, so no row moves when the data lands, and
 * the HEADINGS are real: they are not loading, they are known, and naming the
 * columns while the rows come is the difference between "something is happening"
 * and "something is happening to my payments". Only the cells pulse.
 *
 * The manager totals band and the filter bar are drawn at the heights the real
 * ones occupy, for the same reason. The band is drawn for everyone, because a
 * skeleton cannot know the caller's role without awaiting — and see below for
 * why this file may not await.
 *
 * SYNCHRONOUS, deliberately. `loading.tsx` is a Suspense FALLBACK: an async one
 * suspends on its own await and Next falls back to the nearest boundary above
 * it, so the route gets the workspace's generic skeleton instead of this one.
 * `useTranslations` reads the same messages without awaiting, which is why every
 * other loading.tsx in the app is sync too.
 */
export default function Loading() {
  const t = useTranslations("property.payments")

  const columns = [
    { width: "7.5rem", bar: "w-16" },
    { width: "7.5rem", bar: "w-20" },
    { width: "8rem", bar: "w-20", align: "end" as const },
    { width: "9rem", bar: "w-24" },
    { bar: "w-32" },
    { width: "8.5rem", bar: "w-16" },
    { width: "6.5rem", bar: "w-14" },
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
      </div>

      <div className="flex flex-col gap-3 pb-4" aria-hidden>
        {/* The toolbar at its TRUE shapes (note 36): the compact search pill
            first (this list reads ?q= — at rest it is the w-44 pill, full
            width under sm), then the inline-end cluster — funnel and sort as
            44px icon pills and the view switcher pill — where FilterBar
            seats them. */}
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-11 w-full max-w-64 rounded-pill sm:w-44" />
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
            <TableHead>{t("cols.receipt")}</TableHead>
            <TableHead>{t("cols.date")}</TableHead>
            <TableHead money>{t("cols.amount")}</TableHead>
            <TableHead>{t("cols.method")}</TableHead>
            <TableHead>{t("cols.tenant")}</TableHead>
            <TableHead>{t("cols.unit")}</TableHead>
            <TableHead>{t("cols.reference")}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t("rowActions")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
