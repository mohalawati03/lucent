import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The office-contact page mid-load (note 68): the header band at its real
 * height, then the office's card on the workspace plane — its name bar where
 * the title sits (the name is data), and two tap rows at their real anatomy:
 * the size-9 wash circle beside a text bar, inside the same -mx-2 px-2 py-2
 * min-h-11 row the live links occupy — then the closing note line.
 *
 * No title bar; the chrome prints "Contact" at 32px above the page. Sync, like
 * every loading.tsx here; breathing pulse under the global reduced-motion
 * kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <div
        className="flex min-w-0 flex-col gap-3 rounded-card bg-card p-6 max-sm:p-5"
        aria-hidden
      >
        <div className="flex h-7 items-center">
          <Skeleton className="h-5 w-44 max-w-full" />
        </div>
        {[0, 1].map((row) => (
          <div
            key={row}
            className="-mx-2 flex min-h-11 items-center gap-3 px-2 py-2"
          >
            <Skeleton style={stagger(row)} className="size-9 shrink-0 rounded-circle" />
            <Skeleton style={stagger(row)} className="h-4 w-40 max-w-full" />
          </div>
        ))}
        <div className="flex h-4 items-center">
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
      </div>
    </div>
  )
}
