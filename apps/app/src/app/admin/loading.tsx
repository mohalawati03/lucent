import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * The level-1 metrics dashboard mid-load (note 68): the page's own shape
 * inside the workspace shell — the shell (layout.tsx) already holds the rail
 * and the header still, so this file echoes only what the PAGE will draw: the
 * real PageHeader, then the stat grid with the headline units card at its
 * double span, the status chips, and the growth chart's plane. The bordered
 * planes are deliberate: the admin pages carry borders by design, and a
 * skeleton that redressed them would jump on arrival. Sync; aria-hidden on
 * the pulsing parts; breathing pulse under the global reduced-motion
 * kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("admin.metrics")

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden>
          {[0, 1, 2, 3, 4].map((card) => (
            <div
              key={card}
              className={cn(
                "flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3.5",
                card === 0 && "sm:col-span-2"
              )}
            >
              <div className="flex h-4 items-center">
                <Skeleton style={stagger(card)} className="h-3 w-28" />
              </div>
              <div className={cn("flex items-center", card === 0 ? "h-10" : "h-8")}>
                <Skeleton
                  style={stagger(card)}
                  className={card === 0 ? "h-8 w-32" : "h-6 w-24"}
                />
              </div>
            </div>
          ))}
        </div>

        {/* The two-ring visual band: a circle and a short ledger beside it,
            twice. The rings are `rounded-full` so the skeleton reads as the
            donuts the page draws — empty or full, the geometry is the same. */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-hidden>
          {[0, 1].map((ring) => (
            <div
              key={ring}
              className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-4"
            >
              <Skeleton style={stagger(ring)} className="h-4 w-28" />
              <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
                <Skeleton style={stagger(ring)} className="size-34 shrink-0 rounded-full" />
                <div className="flex min-w-34 flex-1 flex-col gap-2">
                  {[0, 1, 2].map((line) => (
                    <Skeleton key={line} style={stagger(line)} className="h-3 w-full" />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* The this-month band and the plan split (0042). Their headings pulse
            too: on a database that predates the revenue RPC these sections do
            not arrive at all, and a skeleton must not promise a heading it
            cannot keep. */}
        <div className="flex flex-col gap-3" aria-hidden>
          <div className="flex h-5 items-center">
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((card) => (
              <div
                key={card}
                className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3.5"
              >
                <div className="flex h-4 items-center">
                  <Skeleton style={stagger(card)} className="h-3 w-20" />
                </div>
                <div className="flex h-8 items-center">
                  <Skeleton style={stagger(card)} className="h-6 w-24" />
                </div>
                <div className="flex h-4 items-center">
                  <Skeleton style={stagger(card)} className="h-3 w-32 max-w-full" />
                </div>
              </div>
            ))}
          </div>
          {/* The collection-progress meter under the tiles: a label row and the
              full-width track the page fills with the brand meter. */}
          <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card px-4 py-3.5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-2 w-full rounded-full" />
            <div className="flex items-center justify-between">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3" aria-hidden>
          <div className="flex h-5 items-center">
            <Skeleton className="h-4 w-32" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[0, 1].map((tile) => (
              <div
                key={tile}
                className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Skeleton style={stagger(tile)} className="h-3 w-16" />
                  <Skeleton style={stagger(tile)} className="h-3 w-14" />
                </div>
                <div className="flex h-8 items-center">
                  <Skeleton style={stagger(tile)} className="h-6 w-20" />
                </div>
                <Skeleton style={stagger(tile)} className="h-3 w-12" />
                <Skeleton style={stagger(tile)} className="h-1 w-full rounded-full" />
              </div>
            ))}
          </div>
        </div>

        <section className="flex flex-col gap-3">
          <h2 className="heading text-sm">{t("byStatus")}</h2>
          <ul className="flex flex-wrap gap-2" aria-hidden>
            {[0, 1, 2, 3, 4].map((chip) => (
              <li
                key={chip}
                className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5"
              >
                <Skeleton style={stagger(chip)} className="h-4 w-16" />
                <Skeleton style={stagger(chip)} className="h-4 w-6" />
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="heading text-sm">{t("growthTitle")}</h2>
          <div className="rounded-lg border border-border bg-card p-4" aria-hidden>
            <Skeleton className="h-64 w-full" />
          </div>
        </section>
      </div>
    </>
  )
}
