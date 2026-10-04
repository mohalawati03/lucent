import { getTranslations } from "next-intl/server"

/* The comparison (the pricing doc, 0071): on what Lucent does, never on being
   cheaper — every row is true of Lucent and of what an office meets
   elsewhere. A tick is a word for screen readers ("included"), a dash is
   "not offered". */
const ROWS = ["users", "buildings", "storage", "cheques", "brand", "listings", "developer", "setup"] as const

type Cell = { kind: "text"; key: string } | { kind: "yes" } | { kind: "no" }

const LUCENT: Record<(typeof ROWS)[number], Cell> = {
  // Arabic agrees the word with its row: users غير محدودين, the rest غير محدودة
  users: { kind: "text", key: "unlimitedUsers" },
  buildings: { kind: "text", key: "unlimited" },
  storage: { kind: "text", key: "unlimited" },
  cheques: { kind: "yes" },
  brand: { kind: "yes" },
  listings: { kind: "yes" },
  developer: { kind: "yes" },
  setup: { kind: "text", key: "none" },
}

const OTHERS: Record<(typeof ROWS)[number], Cell> = {
  users: { kind: "text", key: "usersLimited" },
  buildings: { kind: "text", key: "lowerTiers" },
  storage: { kind: "text", key: "limitedF" },
  cheques: { kind: "no" },
  brand: { kind: "text", key: "limitedM" },
  listings: { kind: "no" },
  developer: { kind: "no" },
  setup: { kind: "text", key: "common" },
}

export async function PricingCompare() {
  const t = await getTranslations("property.pricing.compare")

  const cell = (c: Cell, strong: boolean) =>
    c.kind === "yes" ? (
      <span className="text-ice text-base" role="img" aria-label={t("yes")}>
        ✓
      </span>
    ) : c.kind === "no" ? (
      <span className="text-muted-foreground" role="img" aria-label={t("no")}>
        —
      </span>
    ) : (
      <span className={strong ? "text-foreground font-medium" : "text-muted-foreground"}>{t(`values.${c.key}`)}</span>
    )

  return (
    <div className="glass mx-auto w-full max-w-2xl rounded-2xl px-4 py-5 sm:px-6">
      <p className="font-heading text-base font-medium">{t("title")}</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-muted-foreground border-border/60 border-b">
              <th className="py-2 pe-3 text-start font-normal">
                <span className="sr-only">{t("feature")}</span>
              </th>
              <th className="text-foreground py-2 pe-3 text-center font-medium">{t("lucent")}</th>
              <th className="py-2 text-center font-normal">{t("others")}</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row} className="border-border/40 border-b last:border-0">
                <th scope="row" className="py-2.5 pe-3 text-start font-normal">
                  {t(`rows.${row}`)}
                </th>
                <td className="py-2.5 pe-3 text-center">{cell(LUCENT[row], true)}</td>
                <td className="py-2.5 text-center">{cell(OTHERS[row], false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
