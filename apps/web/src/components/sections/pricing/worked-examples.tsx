import { getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { formatBaisa, quoteBaisa, quoteIsAtMinimum } from "@/lib/checkout/plan"

/* The spec's six offices (§7.2): active units, archived units. The bills are
   COMPUTED from the same function the checkout quotes with — which is the
   arithmetic of the invoice (0051) — so the table cannot fall out of step
   with what a customer is actually charged. */
const EXAMPLES = [
  [20, 0],
  [40, 0],
  [60, 50],
  [60, 200],
  [150, 100],
  [300, 500],
] as const

const count = (value: number) => value.toLocaleString("en-US")

export async function WorkedExamples() {
  const t = await getTranslations("pricing.examples")

  return (
    <Section width="default" innerClassName="pt-16 pb-12 sm:pt-24 sm:pb-16">
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} ledger={false} />
      </Reveal>

      <Reveal delay={0.1}>
        <div className="glass mx-auto mt-12 max-w-4xl overflow-hidden rounded-2xl">
          <table className="w-full table-fixed text-sm">
            <caption className="sr-only">{t("caption")}</caption>
            <thead>
              <tr className="border-border/70 text-muted-foreground border-b text-xs">
                <th scope="col" className="px-3 py-4 text-start font-medium sm:px-6">
                  {t("head.active")}
                </th>
                <th scope="col" className="px-3 py-4 text-start font-medium sm:px-6">
                  {t("head.archived")}
                </th>
                <th scope="col" className="px-3 py-4 text-end font-medium sm:px-6">
                  {t("head.monthly")}
                </th>
                <th scope="col" className="px-3 py-4 text-end font-medium sm:px-6">
                  {t("head.yearly")}
                  <span className="text-lumen block font-normal">{t("head.yearlyNote")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {EXAMPLES.map(([active, archived]) => {
                const atMinimum = quoteIsAtMinimum("monthly", active, archived)
                return (
                  <tr key={`${active}-${archived}`} className="border-border/50 not-last:border-b">
                    <td className="px-3 py-4 text-start sm:px-6">{count(active)}</td>
                    <td className="text-muted-foreground px-3 py-4 text-start sm:px-6">
                      {count(archived)}
                    </td>
                    <td className="px-3 py-4 text-end sm:px-6">
                      <span dir="ltr" className="font-medium">
                        {formatBaisa(quoteBaisa("monthly", active, archived))}
                      </span>
                      {atMinimum ? (
                        <span className="text-muted-foreground block text-xs">{t("minimum")}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-4 text-end sm:px-6">
                      <span dir="ltr" className="font-medium">
                        {formatBaisa(quoteBaisa("annual", active, archived))}
                      </span>
                      {atMinimum ? (
                        <span className="text-muted-foreground block text-xs">{t("minimum")}</span>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground mx-auto mt-5 max-w-2xl text-center text-sm text-balance">
          {t("note")}
        </p>
      </Reveal>
    </Section>
  )
}
