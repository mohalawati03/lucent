import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The command centre mid-load (note 68), echoing the page's OWN one-screen
 * geometry so nothing jumps when the sections stream in: the context line, ROW 1
 * of headline cards each with a meter track, ROW 2 the units-trend chart beside
 * the clients ring, and ROW 3 the second ring beside the folded
 * figures-and-pills card. It wears the SAME no-scroll plumbing the page does —
 * a flex column that is lg:h-full / lg:min-h-0 with tight gaps — so the skeleton
 * fits one viewport too. Borderless planes exactly like the reports summary this
 * page mirrors: the warm canvas separates one plane from the next, so a skeleton
 * that drew borders would jump on arrival. Sync; aria-hidden on the pulsing
 * parts; breathing pulse under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("admin.metrics")

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex w-full flex-col gap-3 lg:h-full lg:min-h-0 lg:gap-2.5">
        {/* The context line. */}
        <div className="flex flex-wrap gap-x-6" aria-hidden>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-36" />
        </div>

        {/* ROW 1 · the headline cards: label, figure, and the meter track. */}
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

        {/* ROW 2 · the wide trend chart (its heading and current-units figure
            over the chart plane) beside the clients ring — a circle and its
            short ledger, `rounded-full` so the skeleton reads as the donut. */}
        <div
          className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch lg:min-h-0"
          aria-hidden
        >
          <div className="flex flex-col gap-3 rounded-card bg-card p-4 xl:col-span-2">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="w-full" style={{ height: 260 }} />
          </div>
          <div className="flex flex-col gap-3 rounded-card bg-card p-4">
            <Skeleton className="h-5 w-40" />
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
              <Skeleton className="size-34 shrink-0 rounded-full" />
              <div className="flex min-w-34 flex-1 flex-col gap-2">
                {[0, 1, 2].map((line) => (
                  <Skeleton key={line} style={stagger(line)} className="h-3 w-full" />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ROW 3 · the second ring beside the folded card: a figure band over a
            heading and a strip of pills. */}
        <div
          className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch"
          aria-hidden
        >
          <div className="flex flex-col gap-3 rounded-card bg-card p-4">
            <Skeleton className="h-5 w-32" />
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
              <Skeleton className="size-34 shrink-0 rounded-full" />
              <div className="flex min-w-34 flex-1 flex-col gap-2">
                {[0, 1, 2].map((line) => (
                  <Skeleton key={line} style={stagger(line)} className="h-3 w-full" />
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-card bg-card p-4 xl:col-span-2">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {[0, 1, 2, 3].map((figure) => (
                <div key={figure} className="flex flex-col gap-2">
                  <Skeleton style={stagger(figure)} className="h-3 w-16" />
                  <Skeleton style={stagger(figure)} className="h-7 w-20" />
                </div>
              ))}
            </div>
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
      </div>
    </>
  )
}
