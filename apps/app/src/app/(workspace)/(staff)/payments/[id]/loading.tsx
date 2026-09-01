import { useTranslations } from "next-intl"

import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * A payment record mid-load (note 68): the page's own column — max-w-4xl,
 * gap-8 — with the receipt-number bar (the number is data) over the REAL
 * subtitle, the action pills at their 44px, the dense field list at its
 * two-column rhythm, the share row, then the two party/charge cards. Sync;
 * aria-hidden on the pulsing parts; breathing pulse under the global
 * reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("property.payments")

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <div>
        <header className="flex flex-wrap items-start justify-between gap-3 pb-5">
          <div className="min-w-0">
            <div className="flex h-7 items-center" aria-hidden>
              <Skeleton className="h-5 w-40 max-w-full" />
            </div>
            <p className="pt-1 text-sm text-muted-foreground">{t("detailSubtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-2" aria-hidden>
            <Skeleton className="h-11 w-28 rounded-pill" />
            <Skeleton className="h-11 w-24 rounded-pill" />
            <Skeleton className="h-11 w-32 rounded-pill" />
          </div>
        </header>

        <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2" aria-hidden>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((field) => (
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

        {/* the WhatsApp share row */}
        <div className="max-w-md pt-5" aria-hidden>
          <Skeleton className="h-11 w-44 rounded-pill" />
        </div>
      </div>

      <section className="grid gap-4 lg:grid-cols-2" aria-hidden>
        {[0, 1].map((card) => (
          <Card key={card}>
            <CardHeader>
              <div className="flex h-6 items-center">
                <Skeleton className="h-4 w-28" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-3">
                {[0, 1, 2].map((row) => (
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
