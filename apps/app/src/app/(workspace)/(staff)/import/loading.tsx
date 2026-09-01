import { useTranslations } from "next-intl"

import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * The import/export surface mid-load (note 68): the page's own max-w-5xl
 * column — the REAL title over a bar where the subtitle will land (the
 * sentence differs by role, and a skeleton must not promise the manager's
 * wording to staff), the ledger rule kept lit, then the import section (its
 * real heading and body over the wizard's card) and the template section. The
 * manager-only export block is left to arrive with the page: gated furniture
 * a skeleton guesses at is a jump for everyone it guessed wrong for. Sync;
 * aria-hidden on the pulsing parts; breathing pulse under the global
 * reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export default function Loading() {
  const t = useTranslations("property.import")

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      <header className="flex flex-col gap-3 pb-4">
        <div className="min-w-0">
          <h1 className="heading break-words text-xl">{t("title")}</h1>
          <div className="flex h-5 items-center pt-1" aria-hidden>
            <Skeleton className="h-4 w-72 max-w-full" />
          </div>
        </div>
        <hr className="ledger-rule" />
      </header>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="heading text-base">{t("importTitle")}</h2>
          <p className="pt-0.5 text-sm text-muted-foreground">{t("importBody")}</p>
        </div>
        <Card aria-hidden>
          <CardContent>
            {/* the wizard's first step at its real measures (note 36): the
                type picker is a row of rounded-lg BORDERED option cards
                (px-3 py-2.5 ≈ 44px), not pills, and the drop area is the
                min-h-36 rounded-lg dashed zone. */}
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2, 3].map((pill) => (
                  <Skeleton key={pill} style={stagger(pill)} className="h-11 w-36 rounded-lg" />
                ))}
              </div>
              <Skeleton className="h-36 w-full rounded-lg" />
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="heading text-base">{t("template.sectionTitle")}</h2>
          <p className="pt-0.5 text-sm text-muted-foreground">{t("template.body")}</p>
        </div>
        {/* the template pills at their real shape (note 36): centred, and each
            is a two-line pill (name over hint, h-auto py-2.5 ≈ 56px), so the
            band was arriving 16px taller than the h-11 row this promised. */}
        <div className="flex flex-wrap justify-center gap-2" aria-hidden>
          {[0, 1, 2, 3].map((pill) => (
            <Skeleton key={pill} style={stagger(pill)} className="h-14 w-52 rounded-pill" />
          ))}
        </div>
      </section>
    </div>
  )
}
