import Link from "next/link"
import { getTranslations } from "next-intl/server"

import type { Locale } from "@/i18n/config"
import { displayName, formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/format"
import { cn } from "@/lib/utils"

import type { RampUp } from "./data"

const th =
  "border-b border-border bg-card px-3 py-2 text-start text-xs font-semibold text-muted-foreground"
const td = "border-b border-border px-3 py-2.5 align-middle"

/**
 * THE RAMP-UP OFFERS (0066, A4.8): every one ever granted — running, upcoming
 * or ended — what the running ones defer this month, and the number that says
 * whether the offer wins clients or only delays churn: of the ramps that have
 * ended, how many offices stayed on at full price.
 */
export const RampUpsSection = async ({ rampUps, locale }: { rampUps: RampUp[]; locale: Locale }) => {
  const t = await getTranslations("admin.ramp")

  const active = rampUps.filter((r) => r.state === "active")
  const ended = rampUps.filter((r) => r.state === "ended")
  const retained = ended.filter((r) => r.retained === true).length
  const deferred = active.reduce((sum, r) => sum + (r.savingBaisa ?? 0), 0)

  return (
    <section aria-labelledby="admin-ramp-ups" className="flex flex-col gap-3">
      <div>
        <h2 id="admin-ramp-ups" className="heading text-base">
          {t("listTitle")}
        </h2>
        <p className="pt-1 text-sm text-muted-foreground">{t("listDescription")}</p>
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
          <dt className="label-caps text-muted-foreground">{t("activeCount")}</dt>
          <dd className="numeric text-lg font-medium tabular-nums">{formatNumber(active.length, locale)}</dd>
        </div>
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
          <dt className="label-caps text-muted-foreground">{t("deferred")}</dt>
          <dd className="numeric text-lg font-medium tabular-nums">{formatMoney(deferred, locale)}</dd>
        </div>
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
          <dt className="label-caps text-muted-foreground">{t("retention")}</dt>
          <dd className="numeric text-lg font-medium tabular-nums">
            {ended.length === 0 ? "—" : formatPercent((retained / ended.length) * 100, locale, 0)}
          </dd>
          <dd className="numeric text-xs text-muted-foreground">
            {t("retentionOf", { kept: formatNumber(retained, locale), ended: formatNumber(ended.length, locale) })}
          </dd>
        </div>
      </dl>

      {rampUps.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[48rem] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>{t("colClient")}</th>
                <th scope="col" className={th}>{t("colMonths")}</th>
                <th scope="col" className={th}>{t("colStarted")}</th>
                <th scope="col" className={th}>{t("colFullPrice")}</th>
                <th scope="col" className={th}>{t("colState")}</th>
                <th scope="col" className={cn(th, "text-end")}>{t("colSaving")}</th>
              </tr>
            </thead>
            <tbody>
              {rampUps.map((r) => (
                <tr key={r.orgId}>
                  <td className={td}>
                    <Link href={`/admin/organizations/${r.orgId}`} className="font-medium text-foreground hover:underline">
                      {displayName(r.nameEn, r.nameAr, locale)}
                    </Link>
                  </td>
                  <td className={cn(td, "numeric tabular-nums")}>{formatNumber(r.months, locale)}</td>
                  <td className={cn(td, "numeric whitespace-nowrap")}>{formatDate(r.startedAt, locale)}</td>
                  <td className={cn(td, "numeric whitespace-nowrap")}>{formatDate(r.fullPriceFrom, locale)}</td>
                  <td className={td}>
                    {r.state === "ended"
                      ? r.retained
                        ? t("endedKept")
                        : t("endedLost")
                      : t(r.state === "active" ? "running" : "upcoming")}
                  </td>
                  <td className={cn(td, "numeric text-end tabular-nums")}>
                    {r.savingBaisa === null ? "—" : formatMoney(r.savingBaisa, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
