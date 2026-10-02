import { getTranslations } from "next-intl/server"

import { formatBaisa } from "@/lib/checkout/plan"
import { cn } from "@/lib/utils"

/* One month of one building, itemised the way an owner statement reads:
   income, less the expenses allocated to it, less the management fee, and
   the net split by ownership share. Integer baisa, so every line adds up:
   12,450 + 1,200 − 380 − 210 − 145 − 682.5 = 12,232.5, then 60/40. */
const LINES = [
  { key: "rent", baisa: 12_450_000 },
  { key: "ancillary", baisa: 1_200_000 },
  { key: "lifts", baisa: -380_000 },
  { key: "cleaning", baisa: -210_000 },
  { key: "insurance", baisa: -145_000 },
  { key: "fee", baisa: -682_500 },
] as const
const NET = LINES.reduce((sum, line) => sum + line.baisa, 0)
const SHARES = [
  { key: "owner1", baisa: (NET * 60) / 100 },
  { key: "owner2", baisa: (NET * 40) / 100 },
] as const

const amount = (baisa: number) => (baisa < 0 ? `−${formatBaisa(-baisa)}` : formatBaisa(baisa))

/** A drawn owner statement for /rental — illustrative figures, the real layout's logic. */
export async function StatementCard() {
  const t = await getTranslations("rental.statement")

  return (
    <div className="glass mx-auto w-full max-w-md rounded-3xl p-6 sm:p-7" aria-label={t("label")} role="img">
      <div aria-hidden="true">
        <p className="text-eyebrow text-lumen">{t("label")}</p>
        <p className="text-muted-foreground mt-1 text-sm">{t("period")}</p>
        <dl className="mt-5 space-y-2.5 text-sm">
          {LINES.map((line) => (
            <div key={line.key} className="flex items-baseline justify-between gap-4">
              <dt className={cn(line.baisa < 0 && "text-muted-foreground")}>{t(line.key)}</dt>
              <dd dir="ltr" className={cn("font-medium", line.baisa < 0 && "text-muted-foreground font-normal")}>
                {amount(line.baisa)}
              </dd>
            </div>
          ))}
        </dl>
        <div className="border-border/70 mt-4 flex items-baseline justify-between gap-4 border-t pt-4">
          <span className="font-medium">{t("net")}</span>
          <span className="flex items-baseline gap-1.5">
            <span dir="ltr" className="font-heading text-2xl font-light">
              {formatBaisa(NET)}
            </span>
            <span className="text-muted-foreground text-xs">{t("currency")}</span>
          </span>
        </div>
        <p className="text-muted-foreground mt-5 text-xs">{t("shares")}</p>
        <dl className="mt-2 space-y-2 text-sm">
          {SHARES.map((share) => (
            <div key={share.key} className="bg-muted/50 flex items-baseline justify-between gap-4 rounded-xl px-3 py-2">
              <dt>{t(share.key)}</dt>
              <dd dir="ltr" className="font-medium">
                {formatBaisa(share.baisa)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
