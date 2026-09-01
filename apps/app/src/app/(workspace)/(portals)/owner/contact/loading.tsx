import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { RecordCard } from "@/components/shared/record-card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The landlord's office-contact page mid-load (note 68): the title-less header
 * band the live page opens on, the office card at its real anatomy (the name is
 * data, so it pulses; the two tap rows sit at the height they arrive at), then
 * the closing note line.
 *
 * Sync; aria-hidden below the header; breathing pulse under the global
 * reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <div className="flex flex-col gap-3">
        <RecordCard as="section" aria-hidden>
          <div className="flex h-7 items-center">
            <Skeleton className="h-5 w-44 max-w-full" />
          </div>
          <div className="flex flex-col gap-1">
            {[0, 1].map((row) => (
              <div
                key={row}
                className="-mx-2 flex items-center gap-3 px-2 py-2 pointer-coarse:min-h-11"
              >
                <Skeleton style={stagger(row)} className="size-9 shrink-0 rounded-circle" />
                <Skeleton style={stagger(row)} className="h-4 w-40 max-w-full" />
              </div>
            ))}
          </div>
        </RecordCard>

        <div className="flex h-5 items-center" aria-hidden>
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </div>
    </div>
  )
}
