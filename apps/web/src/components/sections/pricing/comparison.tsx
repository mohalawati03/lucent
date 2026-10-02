import { getTranslations } from "next-intl/server"
import { CheckIcon, MinusIcon } from "lucide-react"

import { Reveal } from "@/components/motion/reveal"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"
import { cn } from "@/lib/utils"

const VENDORS = ["lucent", "yardi", "appfolio", "doorloop"] as const
type Vendor = (typeof VENDORS)[number]

/* Brand names stay as their owners write them, in both languages. */
const VENDOR_NAMES: Record<Exclude<Vendor, "lucent">, string> = {
  yardi: "Yardi Breeze",
  appfolio: "AppFolio",
  doorloop: "DoorLoop",
}

/* "text" cells read their words from pricing.compare.<vendor>.<row>; the
   rest are yes / no / limited. Checked against each vendor's own pricing
   page in October 2026 (the note under the table says so): Yardi Breeze
   publishes $1 a unit with a $100 monthly minimum; AppFolio no longer
   publishes a per-unit price and states a 50-unit minimum; DoorLoop's
   Starter is $99 a month billed yearly for up to 10 units (its $69 is a
   time-limited promotion, so it is not quoted). */
type Cell = "text" | "yes" | "no" | "limited"
const ROWS: { key: string; cells: Record<Vendor, Cell> }[] = [
  { key: "price", cells: { lucent: "text", yardi: "text", appfolio: "text", doorloop: "text" } },
  { key: "minimum", cells: { lucent: "text", yardi: "text", appfolio: "text", doorloop: "text" } },
  { key: "cheques", cells: { lucent: "yes", yardi: "no", appfolio: "no", doorloop: "no" } },
  { key: "arabic", cells: { lucent: "yes", yardi: "no", appfolio: "no", doorloop: "no" } },
  { key: "brand", cells: { lucent: "yes", yardi: "limited", appfolio: "limited", doorloop: "limited" } },
  { key: "developer", cells: { lucent: "yes", yardi: "no", appfolio: "no", doorloop: "no" } },
  { key: "support", cells: { lucent: "yes", yardi: "no", appfolio: "no", doorloop: "no" } },
]

/**
 * The honest comparison (spec §7.5): dated, sourced from each vendor's own
 * page, and never overstated — a prospect who catches one wrong claim stops
 * believing the rest. Five columns do not fit a phone, so the table scrolls
 * inside its own frame there, with the row names pinned at the inline start.
 */
export async function PricingComparison() {
  const t = await getTranslations("pricing.compare")
  const brand = await getTranslations("site")

  const mark = (cell: Exclude<Cell, "text">) => {
    if (cell === "yes") {
      return (
        <span className="text-sage inline-flex items-center gap-1.5">
          <CheckIcon aria-hidden="true" className="size-4" strokeWidth={2.5} />
          <span className="sr-only">{t("yes")}</span>
        </span>
      )
    }
    if (cell === "limited") return <span className="text-muted-foreground">{t("limited")}</span>
    return (
      <span className="text-muted-foreground/70 inline-flex items-center">
        <MinusIcon aria-hidden="true" className="size-4" />
        <span className="sr-only">{t("no")}</span>
      </span>
    )
  }

  return (
    <Section width="default" innerClassName="pt-12 pb-16 sm:pt-16 sm:pb-24">
      <Reveal>
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} ledger={false} />
      </Reveal>
      <Reveal delay={0.1}>
        <div className="glass mx-auto mt-12 max-w-5xl overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[40rem] table-fixed text-sm sm:min-w-[46rem]">
            <caption className="sr-only">{t("caption")}</caption>
            <colgroup>
              {/* the pinned names stay narrow on a phone, so Lucent and the
                  first competitor both show before any scrolling */}
              <col className="w-[8.5rem] sm:w-[12rem]" />
              <col />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr className="border-border/70 border-b">
                <th
                  scope="col"
                  className="bg-card/80 sticky start-0 px-4 py-4 text-start text-xs font-medium backdrop-blur sm:px-5"
                >
                  <span className="sr-only">{t("feature")}</span>
                </th>
                {VENDORS.map((vendor) => (
                  <th
                    key={vendor}
                    scope="col"
                    className={cn(
                      "px-4 py-4 text-start font-medium sm:px-5",
                      vendor === "lucent" && "bg-ice-veil/50 text-foreground"
                    )}
                  >
                    {vendor === "lucent" ? brand("name") : VENDOR_NAMES[vendor]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.key} className="border-border/50 not-last:border-b">
                  <th
                    scope="row"
                    className="bg-card/80 sticky start-0 px-4 py-4 text-start align-top font-medium backdrop-blur sm:px-5"
                  >
                    {t(`rows.${row.key}`)}
                  </th>
                  {VENDORS.map((vendor) => {
                    const cell = row.cells[vendor]
                    return (
                      <td
                        key={vendor}
                        className={cn(
                          "px-4 py-4 align-top leading-relaxed sm:px-5",
                          vendor === "lucent" ? "bg-ice-veil/50 text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {cell === "text" ? t(`${vendor}.${row.key}`) : mark(cell)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground mx-auto mt-5 max-w-3xl text-center text-xs text-balance">
          {t("note")}
        </p>
      </Reveal>
    </Section>
  )
}
