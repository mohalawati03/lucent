import { useTranslations } from "next-intl"

import { PORTAL_CARD } from "@/components/portal/surface"
import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * The transfer-confirmation queue mid-load (note 68): the REAL PageHeader
 * (known strings) on the page's max-w-2xl column, then two queue cards — a
 * submission's amount and meta lines over its confirm/reject pill pair — so
 * the arriving queue only fills the silhouette in. Sync; aria-hidden on the
 * pulsing parts; breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("property.payments.confirm")

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      <PageHeader title={t("title")} description={t("subtitle")} />

      <div className="flex flex-col gap-3" aria-hidden>
        {[0, 1].map((card) => (
          <div key={card} className={cn(PORTAL_CARD, "flex flex-col gap-3 p-4")}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex h-5 items-center">
                  <Skeleton style={stagger(card)} className="h-4 w-28" />
                </div>
                <div className="flex h-4 items-center pt-0.5">
                  <Skeleton style={stagger(card)} className="h-3 w-40 max-w-full" />
                </div>
              </div>
              <Skeleton style={stagger(card)} className="h-6 w-16 rounded-pill" />
            </div>
            <Skeleton style={stagger(card)} className="h-3 w-32" />
            <div className="flex flex-wrap justify-end gap-2">
              <Skeleton style={stagger(card)} className="h-9 w-24 rounded-pill" />
              <Skeleton style={stagger(card)} className="h-9 w-24 rounded-pill" />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
