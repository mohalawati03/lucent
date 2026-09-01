import { useTranslations } from "next-intl"

import { Skeleton } from "@/components/ui/skeleton"

/**
 * A building record mid-load (note 68): RecordPage's own order, measure for
 * measure — back line, the brand-wash cover band at its real heights, the
 * identity card (3xl name bar, context line, the edit pill and menu circle at
 * their 44px), one row of six facts, the tab strip with its REAL labels on the
 * real hairline, the three stat tiles, then the overview's two content cards.
 * No tab carries the active bar: which section is opening is genuinely
 * undetermined while the page loads (the strip's links land with ?tab=), and
 * an underline guessed wrong is a lie the arriving page has to correct.
 *
 * The floor plan is left out on purpose: it only renders when the building has
 * units, and a skeleton that guesses at data-dependent furniture jumps harder
 * than one that lets it arrive. Sync; aria-hidden on the pulsing parts;
 * breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const TAB_KEYS = ["overview", "units", "tenants", "documents"] as const

export default function Loading() {
  const t = useTranslations("property.buildings")

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex h-6 items-center" aria-hidden>
        <Skeleton className="h-3 w-24" />
      </div>

      {/* the cover: the office's wash, the same band the record opens with */}
      <div
        aria-hidden
        className="h-28 w-full rounded-card bg-brand-wash sm:h-36 lg:h-44"
      />

      {/* the identity card */}
      <section
        aria-hidden
        className="flex min-w-0 flex-col gap-5 rounded-card bg-card p-7 max-sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <div className="flex h-9 items-center">
              <Skeleton className="h-7 w-64 max-w-full" />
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
          {[0, 1, 2, 3, 4, 5].map((fact) => (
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

      {/* the tab strip: known labels stay words, only the choice is unknown */}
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

      {/* the three stat tiles */}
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
              <Skeleton style={stagger(stat)} className="h-6 w-20 max-w-full" />
            </div>
          </div>
        ))}
      </div>

      {/* the overview's two content cards, list rows on the hairline rhythm */}
      <div className="grid items-start gap-3 lg:grid-cols-2" aria-hidden>
        {[0, 1].map((card) => (
          <div
            key={card}
            className="flex min-w-0 flex-col gap-4.5 rounded-card bg-card p-6 max-sm:p-5"
          >
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-32" />
            </div>
            <div className="flex flex-col">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="flex items-center justify-between gap-3 border-t border-hairline py-3 first:border-0 first:pt-0 last:pb-0"
                >
                  <Skeleton style={stagger(row)} className="h-4 flex-2" />
                  <Skeleton style={stagger(row)} className="h-4 w-16" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
