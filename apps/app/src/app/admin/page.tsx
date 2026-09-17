import Link from "next/link"
import { getTranslations } from "next-intl/server"

import {
  getAdminMetrics,
  getRevenueSummary,
  getUnitsGrowth,
  listCheckoutRequests,
} from "@/components/admin/data"
import { StatCard } from "@/components/admin/stat-card"
import { StatusBadge } from "@/components/admin/status-badge"
import { UnitsGrowthChart } from "@/components/admin/units-growth-chart-lazy"
/* The property dashboard's server-rendered kits, reused as they stand: neither
   file imports anything from the property surface (donut.tsx imports nothing at
   all), so the platform desk spends the same marks the product's own dashboard
   spends and a change to either kit moves both surfaces in one edit. */
import { Donut } from "@/components/property/dashboard/analytics/donut"
import { LegendItem, SegmentBar } from "@/components/property/dashboard/kpi/graphics"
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

  // The month's money as one part-to-whole spine (the kpi/graphics grammar).
  // The RPC builds expected = collected + due, and atRisk is the part of due
  // no prepaid year covers (atRisk ⊆ due) — so collected + dueCovered + atRisk
  // IS the expected total, exactly, with no remainder invented. Clamped at
  // zero so a data quirk can only shorten a segment, never draw a negative
  // one. (The lockedIn StatCard above measures a different axis — collected
  // plus the annual terms' monthly worth — and stays as it is.)
  const dueCovered = revenue
    ? Math.max(revenue.dueMonthBaisa - revenue.atRiskMonthBaisa, 0)
    : 0
  const meterSegments = revenue
    ? [
        {
          key: "collected",
          value: Math.max(revenue.collectedMonthBaisa, 0),
          tone: "brand" as const,
        },
        { key: "dueCovered", value: dueCovered, tone: "cleared" as const },
        {
          key: "atRisk",
          value: Math.max(revenue.atRiskMonthBaisa, 0),
          tone: "overdue" as const,
        },
      ]
    : []
  const meterTotal = meterSegments.reduce((sum, s) => sum + s.value, 0)

  return (
    <>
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

              {/* The month as ONE bar under the tiles — the dashboard kit's
                  segment grammar (kpi/graphics.tsx): collected in the brand,
                  due-covered-by-an-annual-plan in the cleared tone, at risk in
                  overdue, against the expected whole. The bar is decoration
                  over the legend's printed figures, never the figure itself,
                  and it stands down with the section on a pre-0042 database. */}
              {meterTotal > 0 && (
                <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-card px-4 py-3.5">
                  <SegmentBar segments={meterSegments} />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <LegendItem
                      tone="brand"
                      value={formatMoney(revenue.collectedMonthBaisa, locale)}
                      label={tRevenue("collected")}
                    />
                    <LegendItem
                      tone="cleared"
                      value={formatMoney(dueCovered, locale)}
                      label={tRevenue("meterLockedIn")}
                    />
                    <LegendItem
                      tone="overdue"
                      value={formatMoney(revenue.atRiskMonthBaisa, locale)}
                      label={tRevenue("atRisk")}
                    />
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Units by plan, as the dashboard's own server-rendered ring
              (analytics/donut.tsx): two slices, monthly and annual, off the
              revenue summary's unit counts. The ring's legend IS its data
              table — a dot, the name and the exact count on one line — and
              the svg carries the one-sentence summary a screen reader hears.
              Absent with the section when the RPC or the units are not there. */}
          {revenue && totalPlanUnits > 0 && (
            <section
              aria-labelledby="admin-units-plan"
              className="flex flex-col gap-3"
            >
              <h2 id="admin-units-plan" className="heading text-sm">
                {tRevenue("donutTitle")}
              </h2>
              <div className="rounded-lg border border-border bg-card px-4 py-4">
                <Donut
                  /* Zero-unit slices are dropped before the ring is drawn
                     (analytics-band's precedent): a zero slice paints nothing
                     but still puts a "0" line in the legend, claiming a plan
                     nobody is on. The summary, total and aria keep both
                     figures — the sentence saying "0 annual" is the truth,
                     a legend dot for it is not. */
                  slices={[
                    {
                      key: "monthly",
                      label: tRevenue("planMonthly"),
                      value: revenue.monthlyUnits,
                      valueText: nf.format(revenue.monthlyUnits),
                    },
                    {
                      key: "annual",
                      label: tRevenue("planAnnual"),
                      value: revenue.annualUnits,
                      valueText: nf.format(revenue.annualUnits),
                    },
                  ].filter((slice) => slice.value > 0)}
                  total={nf.format(totalPlanUnits)}
                  totalUnit={tRevenue("donutUnit")}
                  totalExact={nf.format(totalPlanUnits)}
                  totalLabel={tRevenue("donutTotalLabel")}
                  summaryLabel={tRevenue("donutAria", {
                    monthly: nf.format(revenue.monthlyUnits),
                    annual: nf.format(revenue.annualUnits),
                  })}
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
