import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * A maintenance request mid-load (note 68): the page's own column — max-w-4xl,
 * gap-8 — with the request's title bar beside its two badge bars (title,
 * status and priority are all data, so all three pulse), the action pills, the
 * dense field list, a description block, then the two-column card section.
 * Sync; aria-hidden throughout — nothing here is known text; breathing pulse
 * under the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8" aria-hidden>
      <div>
        <header className="flex flex-wrap items-start justify-between gap-3 pb-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-7 items-center">
              <Skeleton className="h-5 w-48 max-w-full" />
            </div>
            <Skeleton className="h-6 w-20 rounded-pill" />
            <Skeleton className="h-6 w-16 rounded-pill" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-11 w-24 rounded-pill" />
          </div>
        </header>

        <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
          {[0, 1, 2, 3, 4, 5].map((field) => (
            <div key={field} className="flex flex-col gap-0.5">
              <div className="flex h-4 items-center">
                <Skeleton style={stagger(field)} className="h-3 w-20" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton style={stagger(field)} className="h-4 w-32 max-w-full" />
              </div>
            </div>
          ))}
        </div>

        {/* the description block */}
        <div className="flex flex-col gap-1 pt-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4 w-full max-w-prose" />
          <Skeleton className="h-4 w-3/4 max-w-prose" />
        </div>
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <Card key={card}>
            <CardHeader>
              <div className="flex h-6 items-center">
                <Skeleton className="h-4 w-28" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-3">
                {[0, 1].map((row) => (
                  <div key={row} className="flex flex-col gap-0.5">
                    <div className="flex h-4 items-center">
                      <Skeleton style={stagger(card + row)} className="h-3 w-20" />
                    </div>
                    <div className="flex h-5 items-center">
                      <Skeleton style={stagger(card + row)} className="h-4 w-32 max-w-full" />
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  )
}
