import { getTranslations } from "next-intl/server"

import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

const TERMS = ["active", "archived", "minimum"] as const

/**
 * The price, stated once and completely (the Oct 2026 spec §7.1): the one
 * figure, what an active and an archived unit are, the minimum bill said out
 * loud, and the yearly deal as "two months free" — never as a lower per-unit
 * rate. The figures are literal message strings, so nothing here can drift
 * into a number the invoice does not charge.
 */
export async function PriceBlock() {
  const t = await getTranslations("pricing.hero")

  const strong = (chunks: React.ReactNode) => (
    <strong className="text-foreground font-medium">{chunks}</strong>
  )

  return (
    <div className="glass mx-auto mt-12 w-full max-w-4xl rounded-3xl p-6 text-start sm:p-10">
      <div className="grid gap-8 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12">
        <div className="flex flex-col justify-center">
          <p className="flex items-baseline gap-3">
            <span
              dir="ltr"
              className="font-heading text-[clamp(4.5rem,13vw,7.5rem)] leading-none font-extralight"
            >
              {t("figure")}
            </span>
            <span className="text-h3 text-muted-foreground">{t("figureUnit")}</span>
          </p>
          <p className="text-muted-foreground mt-4 text-base">{t("per")}</p>
        </div>

        <dl className="divide-border/70 self-center divide-y">
          {TERMS.map((key) => (
            <div
              key={key}
              className="grid gap-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="text-sm font-medium">{t(`${key}.term`)}</dt>
              <dd className="text-muted-foreground text-sm leading-relaxed">
                {t.rich(`${key}.body`, { b: strong })}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="border-border/70 mt-8 flex flex-col gap-6 border-t pt-8 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-h3">
            {t.rich("annualTitle", {
              b: (chunks) => <span className="text-lumen">{chunks}</span>,
            })}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">{t("annualBody")}</p>
        </div>
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6">
          <Button variant="luminous" size="xl" asChild>
            <Link href="/demo">{t("cta")}</Link>
          </Button>
          <Link
            href="/subscribe"
            className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4 transition-colors"
          >
            {t("subscribe")}
          </Link>
        </div>
      </div>
    </div>
  )
}
