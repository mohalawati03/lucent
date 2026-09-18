import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The command centre mid-load (note 68), echoing the page's OWN new geometry so
 * nothing jumps when the sections stream in: the context line, the row of
 * headline cards each with a meter track, the figure band, the two-ring "clients
 * at a glance" card, the growth chart with its table, and the needs-attention
 * card. Borderless planes exactly like the reports summary this page now mirrors
 * — the warm canvas separates one plane from the next, so a skeleton that drew
 * borders would jump on arrival. Sync; aria-hidden on the pulsing parts;
 * breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("admin.metrics")

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-6">
        {/* The context line. */}
        <div className="flex flex-wrap gap-x-6" aria-hidden>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-36" />
        </div>

        {/* The headline cards: label, figure, and the meter track at the foot. */}
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          aria-hidden
        >
          {[0, 1, 2, 3].map((card) => (
            <div
              key={card}
              className="flex flex-col gap-3 rounded-card bg-card p-5"
            >
              <Skeleton style={stagger(card)} className="h-3 w-24" />
              <Skeleton style={stagger(card)} className="h-8 w-32" />
              <Skeleton style={stagger(card)} className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>

        {/* The figure band: a quiet label over a figure, four planes. */}
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
          aria-hidden
        >
          {[0, 1, 2, 3].map((figure) => (
            <div key={figure} className="flex flex-col gap-2 rounded-card bg-card p-5">
              <Skeleton style={stagger(figure)} className="h-3 w-16" />
              <Skeleton style={stagger(figure)} className="h-7 w-24" />
            </div>
          ))}
        </div>

        {/* Clients at a glance: two rings side by side, each a circle and a
            short ledger beside it. `rounded-full` so the skeleton reads as the
            donuts the card draws — empty or full, the geometry is the same. */}
        <div className="flex flex-col gap-4 rounded-card bg-card p-6" aria-hidden>
          <Skeleton className="h-5 w-40" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {[0, 1].map((ring) => (
              <div key={ring} className="flex flex-col gap-3">
                <Skeleton style={stagger(ring)} className="h-3 w-20" />
                <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
                  <Skeleton
                    style={stagger(ring)}
                    className="size-34 shrink-0 rounded-full"
                  />
                  <div className="flex min-w-34 flex-1 flex-col gap-2">
                    {[0, 1, 2].map((line) => (
                      <Skeleton
                        key={line}
                        style={stagger(line)}
                        className="h-3 w-full"
                      />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* The growth chapter: heading, the current-units figure, the chart's
            plane and the ledger table beneath it. */}
        <div className="flex flex-col gap-4 rounded-card bg-card p-6" aria-hidden>
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-8 w-28" />
          <Skeleton className="w-full" style={{ height: 260 }} />
          <Skeleton className="h-40 w-full" />
        </div>

        {/* Needs attention: heading over a strip of pills. */}
        <div className="flex flex-col gap-4 rounded-card bg-card p-6" aria-hidden>
          <Skeleton className="h-5 w-32" />
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2].map((pill) => (
              <Skeleton
                key={pill}
                style={stagger(pill)}
                className="h-8 w-40 rounded-md"
              />
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
