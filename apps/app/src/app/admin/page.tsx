import { getTranslations } from "next-intl/server"

import { AdminNav } from "@/components/admin/admin-nav"
import { getAdminMetrics, getUnitsGrowth } from "@/components/admin/data"
import { StatCard } from "@/components/admin/stat-card"
import { StatusBadge } from "@/components/admin/status-badge"
import { UnitsGrowthChart } from "@/components/admin/units-growth-chart-lazy"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import type { SubscriptionStatus } from "@/components/admin/data"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { formatMoney, formatPercent } from "@/lib/format"

/**
 * The level-1 metrics dashboard (§11): MRR, ARR, the headline units under
 * management, organisations by status, churn, and units growth over time. Every
 * figure comes from the backbone aggregate RPCs (admin_metrics_summary /
 * admin_units_growth) — counts and sums only, never a customer row on the wire.
 */
export default async function AdminOverviewPage() {
  const locale = (await resolveLocale()) as Locale
  const t = await getTranslations("admin.metrics")
  const tStatus = await getTranslations("admin.status")

  const [metrics, growth] = await Promise.all([
    getAdminMetrics(),
    getUnitsGrowth(12),
  ])

  const nf = new Intl.NumberFormat(
    locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"
  )

  const statusRows: { status: SubscriptionStatus; count: number }[] = metrics
    ? [
        { status: "active", count: metrics.orgsActive },
        { status: "trial", count: metrics.orgsTrial },
        { status: "past_due", count: metrics.orgsPastDue },
        { status: "read_only", count: metrics.orgsReadOnly },
        { status: "cancelled", count: metrics.orgsCancelled },
      ]
    : []

  return (
    <>
      <AdminNav active="overview" />
      <PageHeader title={t("title")} description={t("description")} />

      {!metrics ? (
        <EmptyState title={t("loadErrorTitle")} body={t("loadError")} />
      ) : (
        <div className="flex flex-col gap-6">
          <section
            aria-label={t("title")}
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            <StatCard
              label={t("unitsHeadline")}
              value={nf.format(metrics.unitsUnderManagement)}
              hint={t("unitsHint")}
              headline
            />
            <StatCard
              label={t("mrr")}
              value={formatMoney(metrics.mrrBaisa, locale)}
            />
            <StatCard
              label={t("arr")}
              value={formatMoney(metrics.arrBaisa, locale)}
            />
            <StatCard
              label={t("totalOrgs")}
              value={nf.format(metrics.orgsTotal)}
            />
            <StatCard
              label={t("churn")}
              value={formatPercent(metrics.churnRatePct, locale, 1)}
            />
          </section>

          <section aria-labelledby="admin-by-status" className="flex flex-col gap-3">
            <h2 id="admin-by-status" className="heading text-sm">
              {t("byStatus")}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {statusRows.map((row) => (
                <li
                  key={row.status}
                  className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5"
                >
                  <StatusBadge
                    status={row.status}
                    label={tStatus(row.status)}
                  />
                  <span className="numeric text-sm tabular-nums text-foreground">
                    {nf.format(row.count)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="admin-growth" className="flex flex-col gap-3">
            <h2 id="admin-growth" className="heading text-sm">
              {t("growthTitle")}
            </h2>
            {growth.length === 0 ? (
              <EmptyState
                title={t("growthEmptyTitle")}
                body={t("growthEmptyBody")}
              />
            ) : (
              <div className="rounded-lg border border-border bg-card p-4">
                <UnitsGrowthChart
                  data={growth}
                  ariaLabel={t("growthAria")}
                  seriesLabel={t("growthSeries")}
                />
                {/* The accessible figures behind the chart, for a reader who
                    cannot use the SVG. */}
                <table className="sr-only">
                  <caption>{t("growthTitle")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("growthMonthCol")}</th>
                      <th scope="col">{t("growthSeries")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {growth.map((point) => (
                      <tr key={point.month}>
                        <td>
                          {new Intl.DateTimeFormat(
                            locale === "ar"
                              ? "ar-OM-u-nu-latn-ca-gregory"
                              : "en-GB",
                            { month: "long", year: "numeric" }
                          ).format(new Date(point.month))}
                        </td>
                        <td>{nf.format(point.units)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  )
}
