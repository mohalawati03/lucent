import { useTranslations } from "next-intl"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * A unit record mid-load (note 68): RecordPage's own order — back line,
 * identity card (the unit number's short 3xl bar, the building line, edit pill
 * and menu circle), the eight facts over two rows, the tab strip with its REAL
 * labels, three stat tiles, the two overview cards. The strip draws ALL six
 * sections, Money included — the manager's view, the same trade the dashboard
 * skeleton makes — and no tab carries the active bar, because which section is
 * opening is undetermined while ?tab= navigations stream. Sync; aria-hidden on
 * the pulsing parts; breathing pulse under the global reduced-motion
 * kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const TAB_KEYS = [
  "overview",
  "money",
  "history",
  "documents",
  "utilities",
  "maintenance",
] as const

export default function Loading() {
  const t = useTranslations("property.units")

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex h-6 items-center" aria-hidden>
        <Skeleton className="h-3 w-24" />
      </div>

      <section
        aria-hidden
        className="flex min-w-0 flex-col gap-5 rounded-card bg-card p-7 max-sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <div className="flex h-9 items-center">
              <Skeleton className="h-7 w-40 max-w-full" />
            </div>
            <div className="flex h-5 items-center pt-1">
              <Skeleton className="h-4 w-48 max-w-full" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-11 w-24 rounded-pill" />
            <Skeleton className="size-11 rounded-pill" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((fact) => (
            <div key={fact} className="flex min-w-0 flex-col gap-0.5">
              <div className="flex h-4 items-center">
                <Skeleton style={stagger(fact)} className="h-3 w-16" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton style={stagger(fact)} className="h-4 w-20 max-w-full" />
              </div>
            </div>
          ))}
        </div>
      </section>

      <nav className="min-w-0">
        <ul className="ledger-edge flex w-full flex-nowrap items-stretch gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TAB_KEYS.map((key) => (
            <li key={key} className="shrink-0">
              <span className="flex items-center px-3 py-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground pointer-coarse:min-h-11">
                {t(`tabs.${key}`)}
              </span>
            </li>
          ))}
        </ul>
      </nav>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden>
        {[0, 1, 2].map((stat) => (
          <div
            key={stat}
            className="flex min-w-0 flex-col gap-1 rounded-card bg-card p-6 max-sm:p-5"
          >
            <div className="flex h-4 items-center">
              <Skeleton style={stagger(stat)} className="h-3 w-16" />
            </div>
            <div className="flex h-8 items-center">
              <Skeleton style={stagger(stat)} className="h-6 w-24 max-w-full" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-2" aria-hidden>
        {[0, 1].map((card) => (
          <div
            key={card}
            className="flex min-w-0 flex-col gap-4.5 rounded-card bg-card p-6 max-sm:p-5"
          >
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-32" />
            </div>
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex flex-col gap-0.5">
                  <div className="flex h-4 items-center">
                    <Skeleton style={stagger(row)} className="h-3 w-20" />
                  </div>
                  <div className="flex h-5 items-center">
                    <Skeleton style={stagger(row)} className="h-4 w-32 max-w-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
