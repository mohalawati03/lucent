import Link from "next/link"
import { getTranslations } from "next-intl/server"

import {
  getAdminMetrics,
  getRevenueSummary,
  getUnitsGrowth,
  listCheckoutRequests,
} from "@/components/admin/data"
import { OverviewDonut } from "@/components/admin/overview-donut"
import { UnitsGrowthChart } from "@/components/admin/units-growth-chart-lazy"
import type { SubscriptionStatus } from "@/components/admin/data"
/* The property dashboard's own server-rendered kits, reused as they stand so
   the platform desk and the product's own reports summary draw the SAME marks
   (founder: "i want the overview in admin to be similar to platform's report's
   page"). The donut is reached through admin/overview-donut, which draws an
   empty ring rather than nothing when every slice is zero. */
import { Meter } from "@/components/property/dashboard/kpi/graphics"
import {
  DashCard,
  DashCardHeader,
  SeeAll,
} from "@/components/property/dashboard/shell/card"
import {
  EmptyNote,
  FigureBand,
  HeadlineCard,
  Stat,
  SummaryTable,
  type SummaryCell,
} from "@/components/property/reports/overview/summary-parts"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { formatDate, formatMoney, formatPercent } from "@/lib/format"

/** The one placeholder a figure with no basis yet is allowed — the reports
 *  summary's own em-dash. */
const NONE = "—"

/**
 * THE LEVEL-1 COMMAND CENTRE (§11), DRESSED AS THE REPORTS SUMMARY.
 *
 * The founder pointed at /reports/summary and asked for the platform overview
 * to read the same way: visual, chart-rich, "shows everything simply". So this
 * page now wears that page's own anatomy and its own components rather than a
 * grid of plain tiles:
 *
 *   1  a row of HEADLINE CARDS, each a big figure over a caption and a tone
 *      meter (reports/overview HeadlineCard + the dashboard Meter);
 *   2  a FIGURE BAND of the remaining recurring-revenue numbers;
 *   3  a "clients at a glance" DashCard holding TWO donut rings — clients by
 *      status and billed units by plan — the pie charts the founder asked for;
 *   4  a "units under management over time" DashCard: the 12-month brand-bar
 *      trend with its months spelled out in a ledger table beneath it;
 *   5  a "needs attention" DashCard of the pills that link on to the work.
 *
 * EVERY figure comes from the backbone aggregate RPCs (admin_metrics_summary,
 * admin_units_growth, admin_revenue_summary) — counts and sums only, never a
 * customer row on the wire — exactly as before.
 *
 * EMPTY IS A FIRST-CLASS STATE. The founder's live data is near-empty until he
 * has customers, so every card, ring and chart draws a designed empty rather
 * than vanishing: a meter draws its full track at zero, a ring draws an unfilled
 * circle with a caption, the trend frames a "no history yet" note. The page is a
 * polished dashboard at zero, matching the reports page's calm density.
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

  const money = (baisa: number) => formatMoney(baisa, locale)
  const num = (text: string): SummaryCell => ({ text, numeric: true })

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

  // The plan-split shares, off the revenue summary's unit counts.
  const totalPlanUnits = revenue
    ? revenue.monthlyUnits + revenue.annualUnits
    : 0

  // ── the month's money, as the headline cards read it ────────────────────────
  const collectedBaisa = revenue ? Math.max(revenue.collectedMonthBaisa, 0) : 0
  const expectedBaisa = revenue ? Math.max(revenue.expectedMonthBaisa, 0) : 0
  const atRiskBaisa = revenue ? Math.max(revenue.atRiskMonthBaisa, 0) : 0
  const collectionPct =
    expectedBaisa > 0 ? (collectedBaisa / expectedBaisa) * 100 : 0

  // The clients-by-status ring's slices, off the metrics counts (demo already
  // excluded by 0043). The full five are handed over INCLUDING any zero — the
  // ring drops the empty arcs itself and the total below still sums them.
  const statusDonutSlices = statusRows.map((row) => ({
    key: row.status,
    label: tStatus(row.status),
    value: row.count,
    valueText: nf.format(row.count),
  }))

  // The growth series has "history" only once a snapshot recorded a non-zero
  // month. An all-zero series (a brand-new command centre, or one whose only
  // workspace is the excluded demo) reads as no history yet.
  const hasGrowth = growth.some((point) => point.units > 0)
  const latestUnits = growth.length ? growth[growth.length - 1].units : 0

  const monthYear = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return new Intl.DateTimeFormat(
      locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
      { month: "long", year: "numeric" }
    ).format(d)
  }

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

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {!metrics ? (
        <EmptyState title={t("loadErrorTitle")} body={t("loadError")} />
      ) : (
        <div className="flex flex-col gap-6">
          {/* THE CONTEXT LINE, the same <dl> the reports summary prints under
              its letterhead: which portfolio, and as of when. It stands in for a
              filter bar — the command centre is always the whole book. */}
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            <div className="flex gap-1.5">
              <dt>{t("scopeLabel")}:</dt>
              <dd className="text-foreground">{t("scopeAllClients")}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt>{t("asOfLabel")}:</dt>
              <dd className="numeric text-foreground">
                {formatDate(new Date(), locale)}
              </dd>
            </div>
          </dl>

          {/* ── 1 · the headline cards ──────────────────────────────────────
              Collected and at-risk this month, the active-client share, and the
              headline units — each a figure over a caption and a tone meter, the
              reports summary's own HeadlineCard. A meter at zero still draws its
              full empty track, so a near-empty command centre reads as a real
              dashboard rather than a broken one. The money cards fall to an
              em-dash on a database that predates the revenue RPC. */}
          <section
            aria-label={t("title")}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <HeadlineCard
              label={tRevenue("collected")}
              value={revenue ? money(collectedBaisa) : NONE}
              href="/admin/organizations"
              caption={
                revenue
                  ? expectedBaisa > 0
                    ? tRevenue("ofExpected", {
                        percent: formatPercent(collectionPct, locale, 0),
                      })
                    : tRevenue("collectionEmpty")
                  : tRevenue("noBillingYet")
              }
              graphic={
                revenue ? (
                  <Meter value={collectedBaisa} total={expectedBaisa} tone="brand" />
                ) : undefined
              }
            />

            <HeadlineCard
              label={tRevenue("atRisk")}
              value={revenue ? money(atRiskBaisa) : NONE}
              href="/admin/cancellations"
              caption={
                revenue
                  ? expectedBaisa > 0
                    ? tRevenue("ofExpectedAmount", { amount: money(expectedBaisa) })
                    : tRevenue("collectionEmpty")
                  : tRevenue("noBillingYet")
              }
              graphic={
                revenue ? (
                  <Meter value={atRiskBaisa} total={expectedBaisa} tone="overdue" />
                ) : undefined
              }
            />

            <HeadlineCard
              label={t("activeClients")}
              value={nf.format(metrics.orgsActive)}
              href="/admin/organizations"
              caption={t("activeOfTotal", {
                active: nf.format(metrics.orgsActive),
                total: nf.format(metrics.orgsTotal),
              })}
              graphic={
                <Meter
                  value={metrics.orgsActive}
                  total={metrics.orgsTotal}
                  tone="cleared"
                />
              }
            />

            <HeadlineCard
              label={t("unitsHeadline")}
              value={nf.format(metrics.unitsUnderManagement)}
              href="/admin/organizations"
              caption={
                revenue && totalPlanUnits > 0
                  ? tRevenue("onAnnual", { n: nf.format(revenue.annualUnits) })
                  : t("unitsHint")
              }
              graphic={
                revenue ? (
                  <Meter
                    value={revenue.annualUnits}
                    total={totalPlanUnits}
                    tone="neutral"
                  />
                ) : undefined
              }
            />
          </section>

          {/* ── 2 · the figure band ─────────────────────────────────────────
              The recurring-revenue numbers the headline cards do not carry —
              MRR, ARR, the client head-count and churn — as the reports
              summary's own borderless figure planes. */}
          <FigureBand
            figures={[
              { label: t("mrr"), value: money(metrics.mrrBaisa) },
              { label: t("arr"), value: money(metrics.arrBaisa) },
              { label: t("totalOrgs"), value: nf.format(metrics.orgsTotal) },
              { label: t("churn"), value: formatPercent(metrics.churnRatePct, locale, 1) },
            ]}
          />

          {/* ── 3 · clients at a glance ─────────────────────────────────────
              Two rings side by side inside one DashCard, stacking on a phone:
              clients by STATUS and billed units by PLAN — the pie charts the
              founder asked for. Either ring draws an EMPTY RING with a caption
              rather than vanishing when its figures are all zero, the state the
              founder actually sees today with only the excluded demo on the
              books. */}
          <DashCard as="section" aria-labelledby="admin-clients" className="p-6">
            <DashCardHeader
              id="admin-clients"
              title={t("clientsGlance")}
              action={<SeeAll href="/admin/organizations" label={t("seeClients")} />}
            />
            <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
              <div className="flex flex-col gap-3">
                <h3 className="text-2xs font-medium text-tertiary-foreground">
                  {t("statusDonutTitle")}
                </h3>
                <OverviewDonut
                  slices={statusDonutSlices}
                  total={nf.format(metrics.orgsTotal)}
                  totalExact={nf.format(metrics.orgsTotal)}
                  totalUnit={t("statusDonutUnit")}
                  totalLabel={t("statusDonutTotalLabel")}
                  summaryLabel={t("statusDonutAria", {
                    active: nf.format(metrics.orgsActive),
                    trial: nf.format(metrics.orgsTrial),
                    pastDue: nf.format(metrics.orgsPastDue),
                    readOnly: nf.format(metrics.orgsReadOnly),
                    cancelled: nf.format(metrics.orgsCancelled),
                  })}
                  emptyCenter={nf.format(0)}
                  emptyAria={t("statusDonutEmptyAria")}
                  emptyCaption={t("statusDonutEmpty")}
                />
              </div>

              <div className="flex flex-col gap-3">
                <h3 className="text-2xs font-medium text-tertiary-foreground">
                  {tRevenue("donutTitle")}
                </h3>
                {/* Units-by-plan needs the revenue RPC; before it answers the
                    ring still draws its empty state rather than leaving the
                    column blank, so the pair always reads as a pair. */}
                <OverviewDonut
                  slices={
                    revenue
                      ? [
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
                        ]
                      : []
                  }
                  total={nf.format(totalPlanUnits)}
                  totalExact={nf.format(totalPlanUnits)}
                  totalUnit={tRevenue("donutUnit")}
                  totalLabel={tRevenue("donutTotalLabel")}
                  summaryLabel={tRevenue("donutAria", {
                    monthly: nf.format(revenue ? revenue.monthlyUnits : 0),
                    annual: nf.format(revenue ? revenue.annualUnits : 0),
                  })}
                  emptyCenter={nf.format(0)}
                  emptyAria={tRevenue("donutEmptyAria")}
                  emptyCaption={tRevenue("donutEmpty")}
                />
              </div>
            </div>
          </DashCard>

          {/* ── 4 · units under management over time ────────────────────────
              The 12-month brand-bar trend (units, not logos), then the months
              themselves in the reports summary's own ledger table — the chart
              and its numbers on screen together, exactly as the collections
              chapter pairs its bars with its table. At zero the whole chapter is
              a framed "no history yet" note rather than a flat line pretending
              to be data. */}
          <DashCard
            as="section"
            aria-labelledby="admin-growth"
            className="gap-4 p-6"
          >
            <DashCardHeader id="admin-growth" title={t("growthTitle")} />
            {!hasGrowth ? (
              <EmptyNote>{t("growthEmptyBody")}</EmptyNote>
            ) : (
              <>
                <Stat value={nf.format(latestUnits)} label={t("unitsHeadline")} />
                <div style={{ width: "100%" }}>
                  <UnitsGrowthChart
                    data={growth}
                    ariaLabel={t("growthAria")}
                    seriesLabel={t("growthSeries")}
                  />
                </div>
                <SummaryTable
                  caption={t("growthTitle")}
                  columns={[
                    { label: t("growthMonthCol") },
                    { label: t("growthSeries"), align: "end" },
                  ]}
                  rows={growth.map((point) => [
                    { text: monthYear(point.month) },
                    num(nf.format(point.units)),
                  ])}
                />
              </>
            )}
          </DashCard>

          {/* ── 5 · needs attention ─────────────────────────────────────────
              What to open next, as the small bordered pills the reports summary
              would wear. Each pill renders only when its source answered, so an
              earlier database shows a shorter strip; when nothing answered at
              all the card holds a calm empty note rather than vanishing. */}
          <DashCard
            as="section"
            aria-labelledby="admin-attention"
            className="p-6"
          >
            <DashCardHeader id="admin-attention" title={tRevenue("attentionTitle")} />
            {attention.length === 0 ? (
              <EmptyNote>{tRevenue("attentionEmpty")}</EmptyNote>
            ) : (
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
            )}
          </DashCard>
        </div>
      )}
    </>
  )
}
