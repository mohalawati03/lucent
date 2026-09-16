import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { AdminNav } from "@/components/admin/admin-nav"
import {
  getAdminMetrics,
  getRevenueSummary,
  getUnitsGrowth,
  listCheckoutRequests,
} from "@/components/admin/data"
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
  const tRevenue = await getTranslations("admin.revenue")

  const [metrics, growth, revenue, requests] = await Promise.all([
    getAdminMetrics(),
    getUnitsGrowth(12),
    getRevenueSummary(),
    listCheckoutRequests(),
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

  // Open checkout requests, in the vocabulary 0041 settles plus the older
  // spellings the subscribers page already tolerates. Null when the table is
  // not readable yet (pre-0038) — the pill simply stays away.
  const openRequests =
    requests === null
      ? null
      : requests.filter((request) =>
          ["requested", "new", "pending"].includes(request.status.toLowerCase())
        ).length

  // The plan-split shares, off the revenue summary's unit counts. The thin
  // bar is decoration over the printed figures, never the figure itself.
  const totalPlanUnits = revenue
    ? revenue.monthlyUnits + revenue.annualUnits
    : 0
  const unitShare = (units: number): number =>
    totalPlanUnits > 0 ? Math.round((units / totalPlanUnits) * 100) : 0

  // The needs-attention strip: only pills whose source answered render, so a
  // pre-0042 database shows fewer pills, never a broken strip.
  const attention: { key: string; label: string; href: string | null }[] = []
  if (revenue) {
    attention.push({
      key: "pendingCancellations",
      label: tRevenue("pendingCancellations", {
        count: revenue.pendingCancellations,
        n: nf.format(revenue.pendingCancellations),
      }),
      href: "/admin/cancellations",
    })
  }
  if (openRequests !== null) {
    attention.push({
      key: "newRequests",
      label: tRevenue("newRequests", {
        count: openRequests,
        n: nf.format(openRequests),
      }),
      href: "/admin/subscribers",
    })
  }
  if (revenue) {
    attention.push({
      key: "newOrgs",
      label: tRevenue("newOrgs", {
        count: revenue.newOrgsMonth,
        n: nf.format(revenue.newOrgsMonth),
      }),
      href: null,
    })
  }

  const planTiles = revenue
    ? [
        {
          key: "monthly",
          label: tRevenue("planMonthly"),
          orgs: revenue.monthlyOrgs,
          units: revenue.monthlyUnits,
        },
        {
          key: "annual",
          label: tRevenue("planAnnual"),
          orgs: revenue.annualOrgs,
          units: revenue.annualUnits,
        },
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

          {/* The this-month money band (0042). Renders only when the revenue
              RPC answered: on a database that predates it the band is simply
              absent, the same quiet absence the rest of the surface practises,
              and nothing else on the page moves. Each figure carries its
              definition as the hint, restating the SQL comment in plain
              words, so the founder never has to wonder what "locked in"
              counts. */}
          {revenue && (
            <section
              aria-labelledby="admin-month"
              className="flex flex-col gap-3"
            >
              <h2 id="admin-month" className="heading text-sm">
                {tRevenue("title")}
              </h2>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  label={tRevenue("expected")}
                  value={formatMoney(revenue.expectedMonthBaisa, locale)}
                  hint={tRevenue("expectedHint")}
                />
                <StatCard
                  label={tRevenue("lockedIn")}
                  value={formatMoney(revenue.lockedInMonthBaisa, locale)}
                  hint={tRevenue("lockedInHint")}
                />
                <StatCard
                  label={tRevenue("atRisk")}
                  value={formatMoney(revenue.atRiskMonthBaisa, locale)}
                  hint={tRevenue("atRiskHint")}
                />
                <StatCard
                  label={tRevenue("collected")}
                  value={formatMoney(revenue.collectedMonthBaisa, locale)}
                  hint={tRevenue("collectedHint")}
                />
              </div>
            </section>
          )}

          {/* Monthly vs annual, as two comparable tiles. The thin bar is each
              cycle's share of the billed units, drawn in the brand hue at two
              opacities (pure CSS — no chart library for two numbers); the
              printed counts are the data, the bar only lets the eye compare. */}
          {revenue && (
            <section
              aria-labelledby="admin-plan-split"
              className="flex flex-col gap-3"
            >
              <h2 id="admin-plan-split" className="heading text-sm">
                {tRevenue("planTitle")}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {planTiles.map((tile) => (
                  <div
                    key={tile.key}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="label-caps text-muted-foreground">
                        {tile.label}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {tRevenue("planOrgs", {
                          count: tile.orgs,
                          n: nf.format(tile.orgs),
                        })}
                      </span>
                    </div>
                    <span className="numeric heading tabular-nums text-2xl text-foreground">
                      {nf.format(tile.units)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {tRevenue("planUnits")}
                    </span>
                    <div
                      aria-hidden
                      className="h-1 w-full overflow-hidden rounded-full bg-primary/15"
                    >
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{ width: `${unitShare(tile.units)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* The needs-attention strip: what to open next, as the same small
              bordered pills the status row wears. Each pill renders only when
              its source answered, so an earlier database shows a shorter
              strip rather than a broken one. */}
          {attention.length > 0 && (
            <section
              aria-labelledby="admin-attention"
              className="flex flex-col gap-3"
            >
              <h2 id="admin-attention" className="heading text-sm">
                {tRevenue("attentionTitle")}
              </h2>
              <ul className="flex flex-wrap gap-2">
                {attention.map((pill) => (
                  <li key={pill.key}>
                    {pill.href ? (
                      <Link
                        href={pill.href}
                        className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {pill.label}
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground">
                        {pill.label}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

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
