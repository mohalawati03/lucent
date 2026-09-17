import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * The cancellations page mid-load (note 68): the page's own shape inside the
 * workspace shell — the shell (layout.tsx) holds the rail and header still,
 * so this echoes only the page: the real PageHeader, then the two sections —
 * the leaving cards and the cancelled register — each under its real heading
 * and description (known strings), the cards at their own geometry (name
 * line, fact grid, sunken contact band) and the table at min-w-[48rem] with
 * px-3 py-2.5 cells. The why-they-leave breakdown is NOT echoed: it renders
 * only when reasons exist, and a skeleton must not promise a section it
 * cannot keep. Sync; aria-hidden on the pulsing parts; breathing pulse under
 * the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("admin.cancellations")

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-10">
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{t("leavingTitle")}</h2>
            <p className="pt-1 text-sm text-muted-foreground">
              {t("leavingDescription")}
            </p>
          </div>
          <div className="flex flex-col gap-3" aria-hidden>
            {[0, 1].map((card) => (
              <div
                key={card}
                className="flex flex-col gap-4 rounded-lg border border-border bg-card px-4 py-4"
              >
                <div className="flex items-center gap-3">
                  <Skeleton style={stagger(card)} className="h-5 w-48 max-w-full" />
                  <Skeleton style={stagger(card)} className="h-3 w-24" />
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[0, 1, 2, 3].map((cell) => (
                    <div key={cell} className="flex flex-col gap-1.5">
                      <Skeleton style={stagger(card)} className="h-3 w-16" />
                      <Skeleton style={stagger(card)} className="h-4 w-24 max-w-full" />
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-1.5 rounded-md bg-muted/40 px-3 py-2.5">
                  <Skeleton style={stagger(card)} className="h-3 w-20" />
                  <Skeleton style={stagger(card)} className="h-4 w-40 max-w-full" />
                  <Skeleton style={stagger(card)} className="h-4 w-32 max-w-full" />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{t("cancelledTitle")}</h2>
            <p className="pt-1 text-sm text-muted-foreground">
              {t("cancelledDescription")}
            </p>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border" aria-hidden>
            <div className="min-w-[48rem]">
              <div className="flex items-center gap-6 border-b border-border px-3 py-2">
                {[0, 1, 2, 3].map((cell) => (
                  <Skeleton
                    key={cell}
                    className={cn("h-3 opacity-70", cell === 0 ? "flex-2" : "flex-1")}
                  />
                ))}
              </div>
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="flex items-center gap-6 border-b border-border px-3 py-2.5 last:border-0"
                >
                  {[0, 1, 2, 3].map((cell) => (
                    <Skeleton
                      key={cell}
                      style={stagger(row)}
                      className={cn("h-4", cell === 0 ? "flex-2" : "flex-1")}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
