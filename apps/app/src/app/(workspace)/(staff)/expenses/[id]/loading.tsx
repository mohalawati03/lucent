import { useTranslations } from "next-intl"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * An expense record mid-load (note 68): the page's own column — max-w-4xl,
 * gap-8 — opening with PageHeader's exact geometry: the REAL title (a known
 * string), a bar where the building line will land (that is data), the action
 * pills, the ledger rule kept lit. Then the facts grid at its 2/3-column
 * rhythm and the invoice block. Sync; aria-hidden on the pulsing parts;
 * breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("property.expenses")

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      {/* PageHeader's own frame: gap-3, pb-4, the rule beneath */}
      <header className="flex flex-col gap-3 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="heading break-words text-xl">{t("detailTitle")}</h1>
            <div className="flex h-5 items-center pt-1" aria-hidden>
              <Skeleton className="h-4 w-44 max-w-full" />
            </div>
          </div>
          <div className="flex flex-wrap gap-3" aria-hidden>
            <Skeleton className="h-11 w-24 rounded-pill" />
            <Skeleton className="h-11 w-24 rounded-pill" />
          </div>
        </div>
        <hr className="ledger-rule" />
      </header>

      <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3" aria-hidden>
        {[0, 1, 2, 3, 4, 5].map((fact) => (
          <div key={fact} className="flex flex-col gap-0.5">
            <div className="flex h-4 items-center">
              <Skeleton style={stagger(fact)} className="h-3 w-20" />
            </div>
            <div className="flex h-5 items-center">
              <Skeleton style={stagger(fact)} className="h-4 w-24 max-w-full" />
            </div>
          </div>
        ))}
      </div>

      {/* the invoice block: heading line, then the attachment row's plane */}
      <section className="flex flex-col gap-3" aria-hidden>
        <div className="flex h-6 items-center">
          <Skeleton className="h-4 w-20" />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-md bg-card px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Skeleton className="size-4 shrink-0" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>
          <Skeleton className="h-9 w-32 shrink-0 rounded-pill" />
        </div>
      </section>
    </div>
  )
}
