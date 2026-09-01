import { useTranslations } from "next-intl"

import { RecordCard } from "@/components/shared/record-card"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { Skeleton } from "@/components/ui/skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The single-building view mid-load (note 68), in the record page's own shape:
 * the back link, the identity card (the name, the address and the four facts are
 * data, so they pulse), the three figure tiles, the statement picker's plane,
 * then the unit and expense registers under their real headings.
 *
 * Every padding is the live component's — RecordCard here is the same card the
 * page arrives in — so tapping a building row lands without a jump. Column
 * headings are real (they are known, not loading). Sync; aria-hidden on the
 * pulsing parts; breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("portal.owner.building")

  const unitColumns = [
    { width: "8.5rem", bar: "w-20" },
    { bar: "w-36" },
    { width: "11rem", bar: "w-24", align: "end" as const },
  ]
  const expenseColumns = [
    { width: "7.5rem", bar: "w-20" },
    { bar: "w-32" },
    { width: "9rem", bar: "w-20", align: "end" as const },
  ]

  return (
    <div className="flex w-full flex-col gap-3">
      {/* the back link to the portfolio */}
      <div className="flex h-5 items-center" aria-hidden>
        <Skeleton className="h-3 w-32" />
      </div>

      {/* the identity card: name, address, and the four facts */}
      <RecordCard as="section" pad="lg" className="gap-5" aria-hidden>
        <div className="min-w-0">
          <div className="flex h-9 items-center">
            <Skeleton className="h-7 w-56 max-w-full" />
          </div>
          <div className="flex h-5 items-center pt-1">
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
          {[0, 1, 2, 3].map((fact) => (
            <div key={fact} className="flex min-w-0 flex-col gap-0.5">
              <Skeleton style={stagger(fact)} className="h-3 w-14" />
              <div className="flex h-5 items-center">
                <Skeleton style={stagger(fact)} className="h-4 w-10" />
              </div>
            </div>
          ))}
        </div>
      </RecordCard>

      {/* the three figure tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" aria-hidden>
        {[0, 1, 2].map((tile) => (
          <RecordCard
            as="div"
            key={tile}
            className={tile === 2 ? "gap-1 max-lg:col-span-2" : "gap-1"}
          >
            <Skeleton style={stagger(tile)} className="h-3 w-24 max-w-full" />
            <div className="flex h-8 items-center">
              <Skeleton style={stagger(tile)} className="h-6 w-28 max-w-full" />
            </div>
          </RecordCard>
        ))}
      </div>

      {/* the statement launcher for this building */}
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
        <h2 className="text-lg font-medium text-foreground">{t("units.heading")}</h2>
        <TableSkeleton
          surface="plane"
          columns={unitColumns}
          rows={3}
          label={t("units.heading")}
          heads={
            <>
              <TableHead className="md:w-[8.5rem]">{t("units.cols.unit")}</TableHead>
              <TableHead>{t("units.cols.tenant")}</TableHead>
              <TableHead align="end" className="md:w-44">
                {t("units.rentFull")}
              </TableHead>
            </>
          }
        />
      </section>

      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-medium text-foreground">{t("expenses.heading")}</h2>
        <TableSkeleton
          surface="plane"
          columns={expenseColumns}
          rows={3}
          label={t("expenses.heading")}
          heads={
            <>
              <TableHead numeric className="md:w-[7.5rem]">
                {t("expenses.cols.date")}
              </TableHead>
              <TableHead>{t("expenses.cols.category")}</TableHead>
              <TableHead money className="md:w-36">
                {t("expenses.cols.amount")}
              </TableHead>
            </>
          }
        />
      </section>
    </div>
  )
}
