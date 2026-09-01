import { useTranslations } from "next-intl"

import { PortalTableSkeleton } from "@/components/portal/tenant/list-skeleton"
import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The rent schedule mid-load (note 68): the header band at the height the real
 * one holds, the outstanding chip, then the schedule's own table — real column
 * names over pulsing cells, at the widths and the breakpoints the arriving
 * table uses, so the list only fills its silhouette in.
 *
 * The title is not drawn: the chrome above already prints "Rent" at 32px and
 * the page's own <h1> is off screen, so a title bar here would be a shape the
 * arriving header deletes. Sync + useTranslations, like every loading.tsx in
 * the app; the pulse is the shared breathing one, frozen by the global
 * reduced-motion kill-switch.
 */
export default function Loading() {
  const t = useTranslations("portal.tenant")

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      {/* the one figure first: the outstanding chip, on the workspace plane */}
      <div
        className="mb-3 flex min-w-0 items-center gap-3 rounded-card bg-card p-5 sm:p-6"
        aria-hidden
      >
        <Skeleton className="size-10 shrink-0 rounded-circle" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-5 w-28" />
        </div>
      </div>

      <PortalTableSkeleton
        label={t("rent.title")}
        minWidth="34rem"
        rows={6}
        columns={[
          { label: t("rent.cols.due"), bar: "w-20" },
          { label: t("rent.cols.period"), className: "max-sm:hidden", bar: "w-32" },
          { label: t("rent.cols.amount"), money: true, bar: "w-20" },
          { label: t("rent.cols.status"), bar: "w-16" },
          { ariaLabel: t("rent.payByTransfer"), className: "w-px", bar: "w-8" },
        ]}
      />
    </div>
  )
}
