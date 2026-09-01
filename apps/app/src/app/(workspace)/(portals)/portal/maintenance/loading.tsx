import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The maintenance surface mid-load (note 68): the header band at its real
 * height, the report-form card on the workspace plane with its heading (a known
 * string, so it stays words), then the history under the same 20px/500 section
 * heading the page draws. The form's fields pulse at the field-row measure; two
 * request planes stand where the list arrives.
 *
 * No title bar — the chrome prints "Maintenance" at 32px above the page. Sync,
 * like every loading.tsx here; aria-hidden on the pulsing parts only, because a
 * heading that is known is not loading; breathing pulse under the global
 * reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("portal.tenant.maintenance")

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <div className="flex flex-col gap-3">
        <section className="flex min-w-0 flex-col gap-4.5 rounded-card bg-card p-6 max-sm:p-5">
          <h2 className="text-lg font-medium text-foreground">{t("newHeading")}</h2>
          <div className="flex flex-col gap-4" aria-hidden>
            {[0, 1].map((row) => (
              <div key={row} className="flex flex-col gap-2">
                <Skeleton style={stagger(row)} className="h-4 w-24" />
                <Skeleton style={stagger(row)} className="h-11 w-full" />
              </div>
            ))}
            {/* the description box, taller than a field row */}
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-24 w-full" />
            </div>
            <Skeleton className="h-11 w-32 rounded-pill" />
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium text-foreground">
            {t("historyHeading")}
          </h2>
          <ul className="flex flex-col gap-3" aria-hidden>
            {[0, 1].map((row) => (
              <li
                key={row}
                className="flex min-w-0 flex-col gap-3 rounded-card bg-card p-6 max-sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <div className="flex h-6 items-center">
                      <Skeleton style={stagger(row)} className="h-4 w-40 max-w-full" />
                    </div>
                    <div className="flex h-4 items-center pt-0.5">
                      <Skeleton style={stagger(row)} className="h-3 w-28" />
                    </div>
                  </div>
                  <Skeleton style={stagger(row)} className="h-6 w-16 rounded-pill" />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
