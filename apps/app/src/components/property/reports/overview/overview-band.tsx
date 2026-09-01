import { getTranslations } from "next-intl/server"

import { Skeleton } from "@/components/ui/skeleton"
import { resolveLocale } from "@/i18n/locale"
import { getDashboardMetrics, getTaskQueue, type QueueRow } from "@/lib/dashboard"
import { formatMoney, formatPercent } from "@/lib/format"
import { loadChequeRegister } from "@/lib/reports/queries/cheque-register"
import { loadExpenseSummary } from "@/lib/reports/queries/expense-summary"
import { loadRentRoll } from "@/lib/reports/queries/rent-roll"
import { loadVacancy } from "@/lib/reports/queries/vacancy"
import { createServerSupabase } from "@/lib/supabase/server"

import { DashCard, DashCardHeader, SeeAll } from "../../dashboard/shell/card"
import { Meter } from "../../dashboard/kpi/graphics"
import { MiniCollectionsChart, MiniOccupancyChart } from "./charts-lazy"
import {
  EmptyNote,
  ExpenseMix,
  HeadlineCard,
  HiddenDataTable,
  SeriesBar,
  SeriesLegend,
  Stat,
  VacancyCost,
  seriesSoft,
  seriesSoftFill,
} from "./summary-parts"

/**
 * THE SUMMARY BAND — the reports landing's glance (founder notes 18/19): one
 * screen carrying every report's headline figures and a chart for each, in the
 * dashboard's own language, because the founder asked the reports page to share
 * the overview's vibes. So it is built out of the overview's parts: the same
 * borderless DashCard planes on the warm canvas (note 8: no card in the
 * workspace wears a border), the same 12px gutters, quiet headers with at most
 * one action, and the same pastel series fills.
 *
 * It is the LANDING's band, not the summary report. /reports/summary renders
 * the full report (summary-report.tsx) — every section the PDF prints, with its
 * data tables on screen — because the founder opened the route, saw this band
 * and said it read as a teaser. The two share their parts through
 * ./summary-parts, so a colour or a caption moves on both at once.
 *
 * Three rows, most important first, each figure a doorway into the full report
 * it summarises:
 *
 *   ROW 1  four headline planes — collected this month, outstanding now,
 *          occupancy, contracted rent — each a big number over an honest
 *          part-to-whole mark, each linking into the report (or the filtered
 *          list) behind it.
 *   ROW 2  the collections trend at a hero grain beside the expense mix,
 *          the dashboard's own 2:1 split.
 *   ROW 3  the occupancy trend, the cheque register's status mix, and the
 *          cost of vacancy.
 *
 * WHERE THE NUMBERS COME FROM (§13: no new aggregates). The trend series and
 * the headline money are the 15-minute dashboard precompute
 * (dashboard_org_metrics, RLS manager+) — the same honest definitions the
 * collections report queries live (migration 0015 mirrors them), already paid
 * for, which is what makes the summary the FASTEST report as note 19 asks.
 * Everything the precompute does not carry is read through the individual
 * reports' OWN query modules — expense-summary over a fixed trailing 30 days,
 * the rent roll's totals, vacancy's lost-revenue arithmetic, the cheque
 * register's per-status groups — so this screen can never disagree with the
 * report it links to. The overdue caption rides the live queue RPC the
 * dashboard greeting already runs.
 *
 * Roles: the reports landing gates to manager+ before this band mounts
 * (financial, §2), and every read here runs under the caller's session client,
 * so RLS stays the boundary underneath. An async server component, streamed
 * under <Suspense> so the page header and the report picker paint first; the
 * two recharts SVGs arrive lazily through ./charts-lazy and everything else is
 * zero-JS server HTML.
 */

/** The fixed trailing-30-day window the expense card reads and links to. */
const expenseWindow = (): { from: string; to: string } => {
  const now = new Date()
  const to = now.toISOString().slice(0, 10)
  const start = new Date(now)
  start.setUTCDate(start.getUTCDate() - 29)
  return { from: start.toISOString().slice(0, 10), to }
}

export const ReportsSummaryBand = async () => {
  const [t, tCat, locale, supabase] = await Promise.all([
    getTranslations("property.reports"),
    getTranslations("property.expenses.category"),
    resolveLocale(),
    createServerSupabase(),
  ])

  const window = expenseWindow()

  // Every read in parallel: the precompute row, the live queue (a nicety — a
  // failure costs the overdue caption, never the band), and the four report
  // queries the individual report pages themselves run, unfiltered, so the
  // summary answers for the whole portfolio the way each report's default
  // view does.
  const [metrics, queue, expenses, rentRoll, vacancy, cheques] = await Promise.all([
    getDashboardMetrics(supabase),
    getTaskQueue(supabase, { isManager: true }).catch((): QueueRow[] => []),
    loadExpenseSummary(supabase, { from: window.from, to: window.to }),
    loadRentRoll(supabase, {}),
    loadVacancy(supabase, {}),
    loadChequeRegister(supabase, {}),
  ])

  // App-wide money convention (lib/format formatMoney): "OMR 1,250.000" — the
  // same notation the KPI strip uses, never a hand-rolled suffix.
  const money = (v: number | string) => formatMoney(v, locale)
  const monthYear = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return new Intl.DateTimeFormat(
      locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
      { month: "long", year: "numeric" }
    ).format(d)
  }

  // ── shapes for the charts ──────────────────────────────────────────────────
  const collections = (metrics?.collectionsSeries ?? []).map((p) => ({
    month: p.month,
    expectedBaisa: Number(p.expected_baisa),
    collectedBaisa: Number(p.collected_baisa),
  }))

  const occupancy = (metrics?.occupancySeries ?? []).map((p) => ({
    month: p.month,
    occupancyPercent: p.occupancy_percent,
  }))
  const occupancyNow =
    metrics && metrics.totalUnits > 0
      ? Math.round((metrics.occupiedUnits / metrics.totalUnits) * 100)
      : null

  /* The share is each category's slice of the WINDOW's total, which is what
     the stacked bar draws — computed once here, formatted through the one
     percent path, so the mark and the words can never disagree. A zero total
     simply prints no share rather than dividing by it. */
  const expenseTotalBaisa = expenses.totals.amountBaisa
  const expenseRows = expenses.byCategory.map((g) => ({
    label: tCat.has(g.key) ? tCat(g.key) : g.key,
    amountBaisa: g.amountBaisa,
    amount: money(g.amountBaisa),
    share:
      expenseTotalBaisa > 0
        ? formatPercent(Math.round((g.amountBaisa / expenseTotalBaisa) * 100), locale)
        : "",
  }))

  const overdue = queue.find((r) => r.key === "overdue_rent")

  // ── ROW 1 · the headline planes ────────────────────────────────────────────
  // The precompute orders collections_series oldest-first (migration 0016
  // `order by months.m`), so the last entry is the current month.
  const thisMonth = collections.at(-1)
  const expectedThisMonth = thisMonth?.expectedBaisa ?? 0
  const collectedThisMonth = thisMonth?.collectedBaisa ?? 0
  const collectedPercent =
    expectedThisMonth > 0
      ? Math.min(100, Math.round((collectedThisMonth / expectedThisMonth) * 100))
      : null

  const outstandingBaisa = metrics ? Number(metrics.outstandingBaisa) : 0
  // Overdue rent is a strict subset of what is outstanding, so the two make an
  // honest part-to-whole: how much of what is owed has already gone past due.
  const overdueBaisa = overdue?.totalBaisa ?? 0
  const overdueCount = overdue?.count ?? 0

  const occupiedUnits = metrics?.occupiedUnits ?? 0
  const vacantUnits = Math.max(0, (metrics?.totalUnits ?? 0) - occupiedUnits)

  // The rent roll's own totals (the same reduce its report and exports print).
  // Contracted against market is a comparison, not a completion, so the meter
  // is read WITH the caption that states the exact percentage — an over-rented
  // portfolio simply shows a full rail and a figure above 100.
  const contractedRent = rentRoll.totals.contractedRentBaisa
  const marketRent = rentRoll.totals.marketRentBaisa
  const ofMarketPercent =
    marketRent > 0 ? Math.round((contractedRent / marketRent) * 100) : null

  // ── ROW 3 · the cheque register's status mix ───────────────────────────────
  // The donut's pastels by GROUP INDEX (note 26b), the same cycling the expense
  // bars use; the legend below maps over the identical array, so dot and
  // segment can never disagree on a status's colour. Identity never rides on
  // the hue — the legend names each status and carries its exact figures.
  const chequeParts = cheques.groups.map((g, index) => ({
    key: g.status,
    value: g.countInGroup,
    fill: seriesSoft(index),
  }))

  return (
    <section aria-label={t("overview.regionLabel")} className="flex flex-col gap-3">
      {/* ROW 1 · four headline planes. The first three read the precompute, so
          they stand down together when no row exists yet; the rent-roll plane
          is a live read and always answers. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics && (
          <>
            <HeadlineCard
              label={t("overview.collections.statLabel")}
              value={money(metrics.collectedThisMonthBaisa)}
              href="/reports/collections"
              caption={
                collectedPercent === null
                  ? undefined
                  : t("overview.headline.ofExpected", {
                      percent: formatPercent(collectedPercent, locale),
                    })
              }
              graphic={
                expectedThisMonth > 0 ? (
                  /* [&>span] reaches the Meter's own fill span: the kit's tone
                     axis speaks brand and status hues, and note 26b wants every
                     summary accent in the DONUT's pastels — the first rung
                     here, the first arc there, one derivation for both. The
                     class outweighs the kit's bg-brand-accent on specificity,
                     so no kit change is needed. */
                  <Meter
                    value={collectedThisMonth}
                    total={expectedThisMonth}
                    className={seriesSoftFill(0)}
                  />
                ) : undefined
              }
            />

            <HeadlineCard
              label={t("overview.headline.outstanding")}
              value={money(outstandingBaisa)}
              href="/contracts?overdue=1"
              caption={
                overdueCount > 0
                  ? t("overview.headline.overdueCount", {
                      count: overdueCount,
                      n: String(overdueCount),
                    })
                  : t("overview.headline.noneOverdue")
              }
              graphic={
                outstandingBaisa > 0 ? (
                  /* The second pastel, not the overdue red (note 26b): the rail
                     is a part-to-whole accent, and the overdue POCKET keeps its
                     meaning in the caption above, which says it in words. */
                  <Meter
                    value={overdueBaisa}
                    total={outstandingBaisa}
                    className={seriesSoftFill(1)}
                  />
                ) : undefined
              }
            />

            <HeadlineCard
              label={t("overview.occupancy.title")}
              value={
                occupancyNow === null ? "—" : formatPercent(occupancyNow, locale)
              }
              href="/reports/vacancy"
              caption={
                metrics.totalUnits > 0
                  ? t("overview.occupancy.statLabel", {
                      occupied: metrics.occupiedUnits,
                      total: metrics.totalUnits,
                    })
                  : undefined
              }
              graphic={
                metrics.totalUnits > 0 ? (
                  /* Occupied wears the third pastel and the vacant remainder
                     stays the neutral track: an unfilled rest is furniture, not
                     a category. */
                  <SeriesBar
                    parts={[
                      { key: "occupied", value: occupiedUnits, fill: seriesSoft(2) },
                      { key: "vacant", value: vacantUnits, fill: "var(--muted)" },
                    ]}
                  />
                ) : undefined
              }
            />
          </>
        )}

        <HeadlineCard
          label={t("figures.contractedRent")}
          value={money(contractedRent)}
          href="/reports/rent-roll"
          caption={
            ofMarketPercent === null
              ? undefined
              : t("overview.headline.ofMarket", {
                  percent: formatPercent(ofMarketPercent, locale),
                })
          }
          graphic={
            marketRent > 0 ? (
              /* The fourth pastel closes row 1's rotation through the donut's
                 four, one rung per headline plane. */
              <Meter
                value={contractedRent}
                total={marketRent}
                className={seriesSoftFill(3)}
              />
            ) : undefined
          }
        />
      </div>

      {/* ROW 2 · the collections trend at the dashboard's own 2:1 beside the
          expense mix — the reference's wide-chart-narrow-chart rhythm. */}
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-3 xl:items-stretch">
        <DashCard
          as="section"
          aria-labelledby="summary-collections-heading"
          className="gap-3 p-5 xl:col-span-2"
        >
          <DashCardHeader
            id="summary-collections-heading"
            title={t("overview.collections.title")}
            action={<SeeAll href="/reports/collections" label={t("overview.open")} />}
          />
          {collections.length === 0 || !metrics ? (
            <EmptyNote>{t("overview.empty")}</EmptyNote>
          ) : (
            <>
              <Stat
                value={money(metrics.collectedThisMonthBaisa)}
                label={t("overview.collections.statLabel")}
              />
              <MiniCollectionsChart
                data={collections}
                height={220}
                labels={{
                  expected: t("overview.collections.expected"),
                  collected: t("overview.collections.collected"),
                }}
                ariaLabel={t("overview.collections.aria", {
                  count: String(collections.length),
                })}
              />
              <HiddenDataTable
                caption={t("overview.collections.tableCaption")}
                head={[
                  t("overview.collections.monthColumn"),
                  t("overview.collections.expected"),
                  t("overview.collections.collected"),
                ]}
                rows={collections.map((p) => [
                  monthYear(p.month),
                  money(p.expectedBaisa),
                  money(p.collectedBaisa),
                ])}
              />
            </>
          )}
        </DashCard>

        <DashCard
          as="section"
          aria-labelledby="summary-expenses-heading"
          className="gap-3 p-5"
        >
          <DashCardHeader
            id="summary-expenses-heading"
            title={t("overview.expenses.title")}
            action={
              <SeeAll
                href={`/reports/expense-summary?from=${window.from}&to=${window.to}`}
                label={t("overview.open")}
              />
            }
          />
          <p className="text-2xs text-tertiary-foreground">
            {t("overview.expenses.windowNote")}
          </p>
          {expenseRows.length === 0 ? (
            <EmptyNote>{t("overview.empty")}</EmptyNote>
          ) : (
            /* The headline total moved INSIDE ExpenseMix (founder, an earlier
               round): the panel owns its own composition — total, bar, rows —
               so the landing and the full report cannot print the same mix two
               ways. The two grey footnotes it used to close on are gone
               (founder, this round); see the component. */
            <ExpenseMix
              rows={expenseRows}
              ariaLabel={t("overview.expenses.aria")}
              total={{
                value: money(expenseTotalBaisa),
                label: t("overview.expenses.totalLabel"),
              }}
              /* Last block in this card, so it takes the row's spare height. */
              fill
            />
          )}
        </DashCard>
      </div>

      {/* ROW 3 · the occupancy trend, the cheque register's mix, the cost of
          vacancy. The trend card carries no header action — the occupancy
          plane above already opens the vacancy report, and a card carries at
          most one quiet control. */}
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3 xl:items-stretch">
        <DashCard
          as="section"
          aria-labelledby="summary-occupancy-heading"
          className="gap-3 p-5"
        >
          <DashCardHeader
            id="summary-occupancy-heading"
            title={t("overview.occupancy.title")}
          />
          {occupancy.length === 0 || !metrics ? (
            <EmptyNote>{t("overview.empty")}</EmptyNote>
          ) : (
            <>
              {occupancyNow !== null && (
                <Stat
                  value={formatPercent(occupancyNow, locale)}
                  label={t("overview.occupancy.statLabel", {
                    occupied: metrics.occupiedUnits,
                    total: metrics.totalUnits,
                  })}
                />
              )}
              <MiniOccupancyChart
                data={occupancy}
                height={170}
                seriesLabel={t("overview.occupancy.series")}
                ariaLabel={t("overview.occupancy.aria", {
                  count: String(occupancy.length),
                })}
              />
              <HiddenDataTable
                caption={t("overview.occupancy.tableCaption")}
                head={[
                  t("overview.occupancy.monthColumn"),
                  t("overview.occupancy.series"),
                ]}
                rows={occupancy.map((p) => [
                  monthYear(p.month),
                  formatPercent(p.occupancyPercent, locale),
                ])}
              />
              {metrics.occupancySeriesApproximated && (
                <p className="text-2xs text-tertiary-foreground">
                  {t("overview.occupancy.derivedNote")}
                </p>
              )}
            </>
          )}
        </DashCard>

        <DashCard
          as="section"
          aria-labelledby="summary-cheques-heading"
          className="gap-3 p-5"
        >
          <DashCardHeader
            id="summary-cheques-heading"
            title={t("hub.chequeRegister.title")}
            action={<SeeAll href="/reports/cheque-register" label={t("overview.open")} />}
          />
          {cheques.totals.count === 0 ? (
            <EmptyNote>{t("empty.chequeRegister")}</EmptyNote>
          ) : (
            <>
              <Stat
                value={money(cheques.totals.amountBaisa)}
                label={t("overview.cheques.countLabel", {
                  count: cheques.totals.count,
                  n: String(cheques.totals.count),
                })}
              />
              <SeriesBar parts={chequeParts} thickness="h-2.5" />
              {/* The register's own per-status sub-totals, count and money —
                  the legend carries the exact figures, so the bar above can
                  stay a decorative mark. */}
              <SeriesLegend
                rows={cheques.groups.map((g) => ({
                  key: g.status,
                  count: String(g.countInGroup),
                  label: t(`chequeStatus.${g.status}`),
                  amount: money(g.amountBaisa),
                }))}
              />
            </>
          )}
        </DashCard>

        <DashCard
          as="section"
          aria-labelledby="summary-vacancy-heading"
          className="gap-3 p-5"
        >
          <DashCardHeader
            id="summary-vacancy-heading"
            title={t("overview.vacancyCost.title")}
            action={<SeeAll href="/reports/vacancy" label={t("overview.open")} />}
          />
          {vacancy.totals.vacantCount === 0 ? (
            <EmptyNote>{t("empty.vacancy")}</EmptyNote>
          ) : (
            /* Visuals-first since round 10, tightened this round (see
               VacancyCost): the headline figure, a slim brand-pastel bar for
               the vacant share, two compact label-and-figure lines sunk to
               the card's foot, and the formula behind a quiet ⓘ instead of a
               sentence in the card body. */
            <VacancyCost
              lostRevenue={money(vacancy.totals.lostRevenueBaisa)}
              lostRevenueLabel={t("figures.lostRevenue")}
              formulaNote={t("notes.lostRevenue")}
              formulaButtonLabel={t("notes.lostRevenueLabel")}
              facts={[
                {
                  value: String(vacancy.totals.vacantCount),
                  label: t("figures.vacantUnits"),
                },
                {
                  value: money(vacancy.totals.monthlyMarketRentBaisa),
                  label: t("figures.monthlyRentForgone"),
                },
              ]}
              /* The share bar needs the whole portfolio's size, which lives on
                 the metrics row rather than the vacancy query; a metrics-less
                 render (total 0) simply drops the bar. */
              share={{
                vacant: vacancy.totals.vacantCount,
                total: metrics?.totalUnits ?? 0,
              }}
            />
          )}
        </DashCard>
      </div>
    </section>
  )
}

/** Suspense fallback: the three rows at their resting shapes — borderless
 *  planes, exactly like the band — so the landing does not jump when it
 *  streams in. */
export const ReportsSummarySkeleton = () => (
  <div className="flex flex-col gap-3" aria-hidden>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex flex-col gap-3 rounded-card bg-card p-5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <div className="flex flex-col gap-3 rounded-card bg-card p-5 xl:col-span-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton style={{ height: 244 }} className="w-full" />
      </div>
      <div className="flex flex-col gap-3 rounded-card bg-card p-5">
        <Skeleton className="h-5 w-32" />
        <Skeleton style={{ height: 244 }} className="w-full" />
      </div>
    </div>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-3 rounded-card bg-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton style={{ height: 160 }} className="w-full" />
        </div>
      ))}
    </div>
  </div>
)
