import { Skeleton } from "@/components/ui/skeleton"

/**
 * The tenant portal home mid-load (note 68), redrawn for the page it now stands
 * in for. There is no greeting bar here any more: the shared portal chrome
 * prints "Hello, {name}!" over its subtitle in the header band, which is above
 * this boundary and never leaves the screen — so what suspends is only the two
 * figure chips and the tenancy card beneath them.
 *
 * Every measure is the page's own: the chips' rounded-card plane at p-5/p-6
 * with the size-10 glyph circle, the record card at its 24px padding (20 under
 * sm) and 18px internal gap, the title row with the badge at its end, and the
 * field list's own one-then-two column grid. Nothing moves when the data lands.
 *
 * SYNCHRONOUS, like every loading.tsx in the app: an async fallback suspends on
 * its own await and hands the route to the boundary above it. aria-hidden
 * throughout; the arriving page announces itself. The pulse is the shared
 * breathing one, frozen by the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  return (
    <div className="flex w-full flex-col gap-3" aria-hidden>
      {/* the two figure chips: rent and balance */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[0, 1].map((chip) => (
          <div
            key={chip}
            className="flex min-w-0 items-center gap-3 rounded-card bg-card p-5 sm:p-6"
          >
            <Skeleton style={stagger(chip)} className="size-10 shrink-0 rounded-circle" />
            <div className="flex min-w-0 flex-col gap-1.5">
              <Skeleton style={stagger(chip)} className="h-3 w-16" />
              <Skeleton style={stagger(chip)} className="h-5 w-28" />
            </div>
          </div>
        ))}
      </div>

      {/* the tenancy card: the unit line over the building, the status badge at
          the row's end, then the four facts */}
      <div className="flex min-w-0 flex-col gap-4.5 rounded-card bg-card p-6 max-sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-36" />
            </div>
            <div className="flex h-4 items-center pt-0.5">
              <Skeleton className="h-3 w-44 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-6 w-16 rounded-pill" />
        </div>
        <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((fact) => (
            <div key={fact} className="flex flex-col gap-0.5">
              <div className="flex h-4 items-center">
                <Skeleton style={stagger(fact)} className="h-3 w-20" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton style={stagger(fact)} className="h-4 w-24" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
