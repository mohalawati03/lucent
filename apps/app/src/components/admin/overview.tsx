import Link from "next/link"
import { getTranslations } from "next-intl/server"

import type {
  AdminMetrics,
  BusinessSummary,
  MapSummary,
  RevenueSummary,
  SubscriptionStatus,
  Trial,
} from "@/components/admin/data"
import { OverviewDonut } from "@/components/admin/overview-donut"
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
} from "@/components/property/reports/overview/summary-parts"
import { EmptyState } from "@/components/shared/empty-state"
import type { Locale } from "@/i18n/config"
import { displayName, formatDate, formatMoney, formatPercent } from "@/lib/format"

/** What the overview draws — every figure already fetched by the page. */
export type OverviewData = {
  metrics: AdminMetrics | null
  revenue: RevenueSummary | null
  business: BusinessSummary | null
  /** Checkout requests still open; null when their table is not readable. */
  openRequests: number | null
  /** The open pipeline's monthly worth at each prospect's plan; null without prospects. */
  pipeline: { monthBaisa: number } | null
  map: MapSummary | null
  trials: Trial[]
}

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
 *   ROW 1  HEADLINE CARDS — MRR against the 800 OMR goal, the clients still
 *          needed to reach it ("the number that matters right now", 0071),
 *          collected and at risk this month — each a big figure over a caption
 *          and a tone meter (HeadlineCard + Meter);
 *   ROW 2  the FREE WEEKS — running, ending, without a decision call, and the
 *          conversion — beside the CLIENTS-BY-STATUS ring;
 *   ROW 3  the PAYING-CLIENTS-BY-PLAN ring beside ONE card that folds the
 *          month's figures (ARR, new, churned, net, pipeline) over the
 *          needs-attention pills.
 *
 * The figures come from the aggregate RPCs (admin_metrics_summary,
 * admin_revenue_summary, admin_business_summary) — counts and sums only. The
 * free weeks' names come off the organisation register the clients page reads.
 *
 * EMPTY IS A FIRST-CLASS STATE. The founder's live data is near-empty until he
 * has customers, so every card, ring and chart draws a designed empty rather
 * than vanishing: a meter draws its full track at zero, a ring draws an unfilled
 * circle with a caption, the trend frames a "no history yet" note. The page is a
 * polished dashboard at zero, matching the reports page's calm density.
 */
export async function AdminOverview({ data, locale }: { data: OverviewData; locale: Locale }) {
  const t = await getTranslations("admin.metrics")
  const tStatus = await getTranslations("admin.status")
  const tRevenue = await getTranslations("admin.revenue")
  const tGoal = await getTranslations("admin.goal")

  const { metrics, revenue, business, openRequests, pipeline, map, trials } = data
  const runningTrials = trials.filter((trial) => trial.stage !== "ended")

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
  // 0071: the free weeks' reminders — day 5, the last day, run out unpaid —
  // and any week still without its decision call. Only when there is one.
  const trialPills = [
    { key: "trialsDay5", n: trials.filter((trial) => trial.stage === "day5").length },
    { key: "trialsDay7", n: trials.filter((trial) => trial.stage === "day7").length },
    { key: "trialsEnded", n: trials.filter((trial) => trial.stage === "ended").length },
    { key: "trialsNoCall", n: runningTrials.filter((trial) => !trial.decisionCallOn).length },
  ] as const
  for (const pill of trialPills) {
    if (pill.n === 0) continue
    attention.push({
      key: pill.key,
      label: tRevenue(pill.key, { count: pill.n, n: nf.format(pill.n) }),
      href: "/admin/subscribers#trials",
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
              MRR against the goal and the clients still needed to reach it —
              on sales, on rental, or a mix — then the month's collected and
              at-risk money. Each a figure over a caption and a tone meter, the
              reports summary's own HeadlineCard; a meter at zero still draws
              its full empty track. The figures fall to an em-dash on a
              database that predates their RPC. */}
          <section
            aria-label={t("title")}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <HeadlineCard
              label={tGoal("mrr")}
              value={business ? money(business.mrrBaisa) : money(metrics.mrrBaisa)}
              href="/admin/subscribers"
              caption={
                business
                  ? tGoal("ofGoal", {
                      percent: formatPercent(business.goalPct, locale, 1),
                      goal: money(business.goalBaisa),
                    })
                  : tRevenue("noBillingYet")
              }
              graphic={
                business ? (
                  <Meter
                    value={Math.min(business.mrrBaisa, business.goalBaisa)}
                    total={business.goalBaisa}
                    tone="brand"
                  />
                ) : undefined
              }
            />

            <HeadlineCard
              label={tGoal("neededTitle")}
              value={
                !business
                  ? NONE
                  : business.mrrBaisa >= business.goalBaisa
                    ? tGoal("reachedShort")
                    : tGoal("about", { n: nf.format(business.needed.mixed) })
              }
              href="/admin/subscribers"
              caption={
                business
                  ? tGoal("neededCaption", {
                      sales: nf.format(business.needed.sales),
                      rental: nf.format(business.needed.rental),
                    })
                  : tRevenue("noBillingYet")
              }
              graphic={
                business ? (
                  <Meter
                    value={business.clients.total}
                    total={business.clients.total + business.needed.mixed}
                    tone="cleared"
                  />
                ) : undefined
              }
            />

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
          </section>

          {/* ── ROW 2 · the free weeks, beside the clients ring ─────────────
              The dashboard home's own ROW 2 shape (a wide card at
              xl:col-span-2 beside a narrow ring). The free weeks are the
              founder's calls to make (0071): how many run, how many end within
              two days, how many still have no decision call, and how many
              finished weeks became paying clients — over the three that end
              soonest. Beside it, CLIENTS BY STATUS, which draws an EMPTY RING
              with a caption rather than vanishing when every slice is zero. */}
          {/* Content-sized like the dashboard home's rows — never a flex-1
              shrinker, which collapsed this row on short laptops. */}
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch">
            <DashCard
              as="section"
              aria-labelledby="admin-trials"
              className="gap-3 p-4 lg:min-h-0 xl:col-span-2"
            >
              <DashCardHeader
                id="admin-trials"
                title={tGoal("trialsTitle")}
                action={<SeeAll href="/admin/subscribers#trials" label={tGoal("seeTrials")} />}
              />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat
                  value={nf.format(business?.trials.running ?? runningTrials.length)}
                  label={tGoal("trialsRunning")}
                />
                <Stat value={nf.format(business?.trials.endingSoon ?? 0)} label={tGoal("trialsEnding")} />
                <Stat
                  value={nf.format(runningTrials.filter((trial) => !trial.decisionCallOn).length)}
                  label={tGoal("trialsNoCall")}
                />
                <Stat
                  value={
                    business?.trials.conversionPct == null
                      ? NONE
                      : formatPercent(business.trials.conversionPct, locale, 0)
                  }
                  label={tGoal("trialsConversion")}
                />
              </div>
              {runningTrials.length === 0 ? (
                <p className="text-sm text-muted-foreground">{tGoal("trialsEmpty")}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border">
                  {runningTrials.slice(0, 3).map((trial) => (
                    <li key={trial.orgId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                      <Link
                        href={`/admin/organizations/${trial.orgId}`}
                        className="text-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {displayName(trial.nameEn, trial.nameAr, locale)}
                      </Link>
                      <span className="numeric text-xs text-muted-foreground">
                        {[
                          tGoal(trial.plan === "sales" ? "plan_sales" : "plan_rental"),
                          trial.stage === "day7"
                            ? tGoal("lastDay")
                            : tGoal("dayOf", { n: nf.format(trial.day ?? 1) }),
                          trial.decisionCallOn
                            ? tGoal("callOn", { date: formatDate(trial.decisionCallOn, locale) })
                            : tGoal("noCall"),
                        ].join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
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

          {/* ── ROW 3 · paying clients by plan, beside the month's figures and
              the needs-attention pills ────────────────────────────────────────
              The second ring — PAYING CLIENTS BY PLAN (0071), empty state kept
              — beside ONE card that folds the month's figures over the "what
              to open next" pills, so the whole overview keeps to one viewport. */}
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch">
            <DashCard as="section" aria-labelledby="admin-plan" className="gap-3 p-4">
              <DashCardHeader id="admin-plan" title={tGoal("planDonutTitle")} />
              <OverviewDonut
                slices={
                  business
                    ? [
                        {
                          key: "sales",
                          label: tGoal("plan_sales"),
                          value: business.clients.sales,
                          valueText: nf.format(business.clients.sales),
                        },
                        {
                          key: "rental",
                          label: tGoal("plan_rental"),
                          value: business.clients.rental,
                          valueText: nf.format(business.clients.rental),
                        },
                      ]
                    : []
                }
                total={nf.format(business?.clients.total ?? 0)}
                totalExact={nf.format(business?.clients.total ?? 0)}
                totalUnit={tGoal("planDonutUnit")}
                totalLabel={tGoal("planDonutTotalLabel")}
                summaryLabel={tGoal("planDonutAria", {
                  sales: nf.format(business?.clients.sales ?? 0),
                  rental: nf.format(business?.clients.rental ?? 0),
                })}
                emptyCenter={nf.format(0)}
                emptyAria={tGoal("planDonutEmptyAria")}
                emptyCaption={tGoal("planDonutEmpty")}
              />
            </DashCard>

            <DashCard
              as="section"
              aria-labelledby="admin-attention"
              className="gap-3 p-4 xl:col-span-2"
            >
              {/* The month's figures the headline cards do not carry — ARR,
                  the clients won and lost, the net, and the open pipeline at
                  each prospect's plan — as the reports summary's figure planes. */}
              <FigureBand
                figures={[
                  { label: t("arr"), value: money(business?.arrBaisa ?? metrics.arrBaisa) },
                  { label: tGoal("newMonth"), value: business ? nf.format(business.newMonth) : NONE },
                  { label: tGoal("churnedMonth"), value: business ? nf.format(business.churnedMonth) : NONE },
                  {
                    label: tGoal("netMonth"),
                    value: !business
                      ? NONE
                      : business.netMonth > 0
                        ? `\u2066+${nf.format(business.netMonth)}\u2069`
                        : nf.format(business.netMonth),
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
