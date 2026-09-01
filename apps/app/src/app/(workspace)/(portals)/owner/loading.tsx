import { useTranslations } from "next-intl"

import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The landlord's portfolio mid-load (note 68), in the shape the redressed page
 * actually arrives in: two figure tiles, the trend card, the statement picker's
 * plane, then the buildings register under its real 20px heading.
 *
 * No greeting bar any more — the chrome above prints "Hello, {name}!" and it is
 * already on screen, so a skeleton for it would be a placeholder for something
 * that is not loading. Column headings are real for the same reason (they are
 * known, not loading); only the cells pulse. Sync; aria-hidden on the pulsing
 * parts; breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("portal.owner.portfolio")

  const columns = [
    { bar: "w-40" },
    { width: "6rem", bar: "w-12", align: "end" as const },
    { width: "7rem", bar: "w-10", align: "end" as const },
    { width: "10rem", bar: "w-24", align: "end" as const },
  ]

  return (
    <div className="flex w-full flex-col gap-3">
      {/* the two figures */}
      <div className="grid grid-cols-2 gap-3" aria-hidden>
        {[0, 1].map((tile) => (
          <RecordCard as="div" key={tile} className="gap-1">
            <Skeleton style={stagger(tile)} className="h-3 w-24 max-w-full" />
            <div className="flex h-8 items-center">
              <Skeleton style={stagger(tile)} className="h-6 w-32 max-w-full" />
            </div>
          </RecordCard>
        ))}
      </div>

      {/* The trend card, headed by its real title — and by the plane of the
          range toggle that arrives with it, at the header's inline-end where
          the Segmented lands, so the header does not re-lay-out on arrival. The
          key beneath it is a placeholder for two named series, not one. */}
      <RecordCard as="section">
        <RecordCardHeader
          title={t("trendTitle")}
          description={t("shareAdjustedNote")}
          action={<Skeleton aria-hidden className="h-11 w-44 max-w-full rounded-pill" />}
        />
        <div className="flex flex-col gap-3" aria-hidden>
          <Skeleton className="-mt-2.5 h-3 w-40 max-w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </RecordCard>

      {/* the statement launcher: the preset pills, the date pair, the buttons */}
      <RecordCard as="section" aria-hidden>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-40 max-w-full" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2].map((pill) => (
              <Skeleton key={pill} style={stagger(pill)} className="h-11 w-28 rounded-pill" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[0, 1].map((field) => (
              <div key={field} className="flex flex-col gap-1">
                <Skeleton style={stagger(field)} className="h-3 w-12" />
                <Skeleton style={stagger(field)} className="h-8 w-full pointer-coarse:h-11" />
              </div>
            ))}
          </div>
          <Skeleton className="h-11 w-full rounded-pill sm:w-48" />
        </div>
      </RecordCard>

      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-medium text-foreground">{t("buildingsHeading")}</h2>
        <TableSkeleton
          surface="plane"
          columns={columns}
          rows={4}
          label={t("buildingsHeading")}
          heads={
            <>
              <TableHead>{t("cols.building")}</TableHead>
              <TableHead money className="md:w-24">
                {t("cols.share")}
              </TableHead>
              <TableHead money className="md:w-28 max-md:hidden">
                {t("cols.occupancy")}
              </TableHead>
              <TableHead money className="md:w-40">
                {t("cols.income")}
              </TableHead>
            </>
          }
        />
      </section>
    </div>
  )
}
