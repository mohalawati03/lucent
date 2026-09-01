import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The cheque calendar mid-load — the month grid's own shape, not a table's.
 *
 * The route had no skeleton of its own, so it fell through to the workspace's
 * generic one and a reader switching from the list to the calendar watched a
 * table's rows appear where a grid was about to be. This draws the real block:
 * the month title and its three controls, the Dune weekday band, and six weeks
 * of 5rem day cells at the heights the real ones occupy, so nothing moves when
 * the month lands.
 *
 * Six rows, not five: most months need six, and a skeleton that is one row short
 * moves the legend up the moment the data arrives.
 *
 * aria-hidden throughout, matching every other skeleton in the app — the
 * arriving page announces itself.
 */
export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeaderSkeleton withTitle={false} withAction />

      <div className="flex flex-col gap-3" aria-hidden>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-5 w-40 rounded-md" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 w-16 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
          </div>
        </div>

        {/* Mirrors the live calendar's surface: TableScroller surface="plane",
            the founder's borderless card — canvas separation, no border. */}
        <div className="overflow-hidden rounded-card bg-card px-3 py-4">
          <div className="grid grid-cols-7 border-b border-hairline">
            {Array.from({ length: 7 }, (_, day) => (
              <div key={day} className="flex justify-center px-2 py-2">
                <Skeleton className="h-3 w-8 rounded-sm opacity-70" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }, (_, cell) => (
              <div
                key={cell}
                className="flex min-h-20 flex-col justify-between border-b border-e border-hairline p-1.5"
              >
                <Skeleton
                  // Start each cell mid-cycle so neighbours never pulse in
                  // lockstep — the rhythm every other skeleton in the app uses.
                  style={{ animationDelay: `${cell * -60}ms` }}
                  className="h-3 w-4 rounded-sm"
                />
                <Skeleton
                  style={{ animationDelay: `${cell * -60}ms` }}
                  className="h-3.5 w-16 rounded-sm"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Skeleton className="h-3.5 w-20 rounded-sm" />
          <Skeleton className="h-3.5 w-20 rounded-sm" />
          <Skeleton className="h-3.5 w-24 rounded-sm" />
        </div>
      </div>
    </div>
  )
}
