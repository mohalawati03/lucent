import Link from "next/link"
import { getTranslations } from "next-intl/server"

import {
  getAdminMetrics,
  getMapSummary,
  getRevenueSummary,
  getUnitsGrowth,
  listAccountFlags,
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
} from "@/components/property/reports/overview/summary-parts"
import { EmptyState } from "@/components/shared/empty-state"
import { listProspects, pipelineForecast } from "@/lib/admin-prospects"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { formatDate, formatMoney, formatPercent } from "@/lib/format"

/** The one placeholder a figure with no basis yet is allowed — the reports
 *  summary's own em-dash. */
const NONE = "—"

/**
 * THE LEVEL-1 COMMAND CENTRE (§11), DRESSED AS THE REPORTS SUMMARY AND LOCKED
 * TO ONE SCREEN.
 *
 * The founder pointed at /reports/summary and asked for the platform overview
 * to read the same way — visual, chart-rich, "shows everything simply" — and
 * then to FIT ONE VIEWPORT with no scroll, exactly like the workspace dashboard
 * home. So the page wears that page's own components inside the dashboard's own
 * no-scroll plumbing (a flex column that is lg:h-full / lg:min-h-0, tight gaps,
 * cards that stretch to share the height) rather than a tall stack of bands:
 *
 *   the context line  which portfolio, as of when — the reports <dl>;
 *   ROW 1  HEADLINE CARDS — collected, at risk, active clients, units — each a
 *          big figure over a caption and a tone meter (HeadlineCard + Meter);
 *   ROW 2  the 12-month UNITS TREND (the chart alone now — its ledger table is
 *          dropped, since that table is what pushed the page past one screen)
 *          beside the CLIENTS-BY-STATUS ring;
 *   ROW 3  the UNITS-BY-PLAN ring beside ONE card that folds the recurring-
 *          revenue figures (MRR, ARR, orgs, churn) over the needs-attention
 *          pills — the two former full-width bands share a card now.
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

  const [metrics, growth, revenue, requests, prospects, flags, map] = await Promise.all([
    getAdminMetrics(),
    getUnitsGrowth(12),
    getRevenueSummary(),
    listCheckoutRequests(),
    listProspects(),
    listAccountFlags(),
    getMapSummary(),
  ])
  // 0064: the open pipeline at today's list price (0.950 a unit, minimum and
  // maximum applied) — the fifth figure beside MRR, in the band's empty slot.
  const pipeline = prospects ? pipelineForecast(prospects) : null

  const nf = new Intl.NumberFormat(
    locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"
  )

  const money = (baisa: number) => formatMoney(baisa, locale)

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
  // 0066: the quiet review flags, only when there is something to look at
  if (flags && flags.length > 0) {
    const accounts = new Set(flags.map((f) => f.orgId)).size
    attention.push({
      key: "review",
      label: tRevenue("toReview", { count: accounts, n: nf.format(accounts) }),
      href: "/admin/review",
    })
  }
  // 0067: the field map's two desk jobs, only when there is one to do
  if (map && map.review > 0) {
    attention.push({
      key: "mapReview",
      label: tRevenue("mapReview", { count: map.review, n: nf.format(map.review) }),
      href: "/admin/map/review",
    })
  }
  if (map && map.research > 0) {
    attention.push({
      key: "mapResearch",
      label: tRevenue("mapResearch", { count: map.research, n: nf.format(map.research) }),
      href: "/admin/map/research",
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
    /* The whole page is ONE viewport-tall column: the header sits inside the
       lg:h-full lock so its height is absorbed rather than added on top of a
       full-height body, and the metrics column below takes the slack with
       flex-1/min-h-0 — the same plumbing the workspace dashboard-home uses so
       it never scrolls. */
    <div className="flex w-full flex-col gap-3 lg:h-full lg:min-h-0 lg:gap-2.5">
      {/* No PageHeader here, exactly like the dashboard home: the shell's header
          band already names the page, and the second title cost the one-screen
          fit its margin. */}
      {!metrics ? (
        <EmptyState title={t("loadErrorTitle")} body={t("loadError")} />
      ) : (
        <div className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:gap-2.5">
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

          {/* ── ROW 1 · the headline cards ──────────────────────────────────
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

          {/* ── ROW 2 · units under management over time, beside the clients
              ring ─────────────────────────────────────────────────────────────
              The dashboard home's own ROW 2 shape (a wide chart card at
              xl:col-span-2 beside a narrow ring), so the two surfaces of one
              product draw the same row. The 12-month brand-bar trend rides the
              wide card ALONE now: its ledger table (a full month-by-month
              SummaryTable) is what pushed the page past one screen, so the chart
              rides alone — its headline figure already sits in the KPI row above —
              and the table lives in full inside /admin/organizations. At zero the card frames a
              "no history yet" note rather than a flat line pretending to be data.
              Beside it, CLIENTS BY STATUS — the pie the founder asked for — which
              draws an EMPTY RING with a caption rather than vanishing when every
              slice is zero, the state the near-empty command centre shows today. */}
          {/* Content-sized like the dashboard home's rows — never a flex-1
              shrinker, which collapsed this row on short laptops. */}
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch">
            <DashCard
              as="section"
              aria-labelledby="admin-growth"
              className="gap-3 p-4 lg:min-h-0 xl:col-span-2"
            >
              <DashCardHeader id="admin-growth" title={t("growthTitle")} />
              {!hasGrowth ? (
                <EmptyNote>{t("growthEmptyBody")}</EmptyNote>
              ) : (
                <>
                  <div className="min-h-0 flex-1" style={{ width: "100%" }}>
                    <UnitsGrowthChart
                      data={growth}
                      ariaLabel={t("growthAria")}
                      seriesLabel={t("growthSeries")}
                    />
                  </div>
                </>
              )}
            </DashCard>

            <DashCard as="section" aria-labelledby="admin-status" className="gap-3 p-4">
              <DashCardHeader
                id="admin-status"
                title={t("statusDonutTitle")}
                action={<SeeAll href="/admin/organizations" label={t("seeClients")} />}
              />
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
            </DashCard>
          </div>

          {/* ── ROW 3 · units by plan, beside the recurring-revenue figures and
              the needs-attention pills ────────────────────────────────────────
              The second ring — billed UNITS BY PLAN, empty state kept — beside
              ONE card that FOLDS the two former full-width bands: the
              recurring-revenue FigureBand (MRR, ARR, orgs, churn) on top, and the
              "what to open next" needs-attention pills beneath it. Two tall bands
              become one shared card so the whole overview keeps to a single
              viewport. */}
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch">
            <DashCard as="section" aria-labelledby="admin-plan" className="gap-3 p-4">
              <DashCardHeader id="admin-plan" title={tRevenue("donutTitle")} />
              {/* Units-by-plan needs the revenue RPC; before it answers the ring
                  still draws its empty state rather than leaving the card blank. */}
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
            </DashCard>

            <DashCard
              as="section"
              aria-labelledby="admin-attention"
              className="gap-3 p-4 xl:col-span-2"
            >
              {/* The recurring-revenue numbers the headline cards do not carry —
                  MRR, ARR, the client head-count and churn — as the reports
                  summary's own figure planes, on top of the card. */}
              <FigureBand
                figures={[
                  { label: t("mrr"), value: money(metrics.mrrBaisa) },
                  { label: t("arr"), value: money(metrics.arrBaisa) },
                  { label: t("totalOrgs"), value: nf.format(metrics.orgsTotal) },
                  {
                    label: t("churn"),
                    value: formatPercent(metrics.churnRatePct, locale, 1),
                  },
                  ...(pipeline
                    ? [{ label: t("pipeline"), value: money(pipeline.monthBaisa) }]
                    : []),
                ]}
              />

              {/* What to open next: each pill renders only when its source
                  answered, so an earlier database shows a shorter strip; when
                  nothing answered at all the strip holds a calm empty note
                  rather than vanishing. */}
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
        </div>
      )}
    </div>
  )
}
