import { getTranslations } from "next-intl/server"

import { resolveLocale } from "@/i18n/locale"
import { getDashboardMetrics, getTaskQueue, type QueueRow } from "@/lib/dashboard"
import { displayName, formatDate, formatMoney, formatPercent } from "@/lib/format"
import { loadChequeRegister } from "@/lib/reports/queries/cheque-register"
import { loadExpenseSummary } from "@/lib/reports/queries/expense-summary"
import { loadRentRoll } from "@/lib/reports/queries/rent-roll"
import { loadVacancy } from "@/lib/reports/queries/vacancy"
import { createServerSupabase } from "@/lib/supabase/server"

import { DashCard, DashCardHeader, SeeAll } from "../dashboard/shell/card"
import { Meter } from "../dashboard/kpi/graphics"
import { MiniCollectionsChart, MiniOccupancyChart } from "./overview/charts-lazy"
import {
  EmptyNote,
  ExpenseMix,
  FigureBand,
  HeadlineCard,
  SeriesBar,
  SeriesLegend,
  Stat,
  SummaryTable,
  VacancyCost,
  seriesSoft,
  seriesSoftFill,
  type SummaryCell,
} from "./overview/summary-parts"

/**
 * THE SUMMARY REPORT, ON SCREEN AND WHOLE (founder, note 27).
 *
 * The founder opened the PDF, then opened /reports/summary, and said the
 * obvious thing: "you see the full content of the summary report page when in
 * print mode? that IS what should be displayed in the summary page when
 * clicked (similar to the other reports)". The route had been rendering the
 * LANDING's glance band — six small cards, most of their numbers hidden inside
 * charts and sr-only tables — which reads as a picker's preview rather than a
 * report. The paper carried more than the screen, which is backwards.
 *
 * So this is the whole document, in the anatomy every other report page wears
 * (components/property/reports/report-page.tsx):
 *
 *   letterhead   the PageHeader's title over its context line, with the export
 *                action at the inline end — the page's own route supplies it.
 *   context      the scope-and-date <dl> a report prints under its filter bar,
 *                and the same two lines the PDF stamps in its meta block.
 *   figures      the headline planes, then a SECTION PER CHAPTER, each with its
 *                chart AND its numbers on screen in the ledger dress
 *                (report-view.tsx): hairline rows, tabular figures, a heavy
 *                rule over the totals.
 *
 * Section for section, this is the PDF's own running order, so paper and screen
 * are the same document at two grains:
 *
 *   1  portfolio headline numbers      5  occupancy by building
 *   2  collections trend + by month    6  cheque pipeline + by status
 *   3  expense mix + by category       7  rent roll totals
 *   4  occupancy trend + by month      8  vacancy cost and maintenance load
 *
 * WHERE THE NUMBERS COME FROM (§13: no new aggregates). Identical sources to
 * the PDF route and to the landing's band — the 15-minute dashboard precompute
 * for the trend series and the headline money, the individual reports' OWN
 * query modules for everything else, and the live task queue for the overdue
 * and open-maintenance counts. Nothing is computed here that is not already
 * computed for the paper, which is what makes the three views incapable of
 * disagreeing.
 *
 * SCOPE IS THE WHOLE PORTFOLIO, and the context line says so out loud. There
 * is deliberately no filter bar: the trend series come from the org-wide
 * precompute and cannot be narrowed to one building, so a building chip would
 * silently filter half this page and leave the other half answering for
 * everything. A report that quietly mixes two scopes is worse than one that
 * states its own.
 *
 * Roles: the route gates to manager+ before this mounts (financial, §2), and
 * every read runs under the caller's session client, so RLS stays the boundary
 * underneath. An async server component streamed under <Suspense>; the two
 * recharts SVGs arrive lazily and everything else is zero-JS server HTML.
 */

/** The fixed trailing-30-day window the expense chapter reads and links to. */
const expenseWindow = (): { from: string; to: string } => {
  const now = new Date()
  const to = now.toISOString().slice(0, 10)
  const start = new Date(now)
  start.setUTCDate(start.getUTCDate() - 29)
  return { from: start.toISOString().slice(0, 10), to }
}

/** The one placeholder a report is allowed: a figure with no basis yet. */
const NONE = "—"

/**
 * A chapter of the report: the card's plane, its quiet title row with at most
 * one link out to the full report behind it, and whatever the chapter draws.
 * Section elements labelled by their own heading, so the page's landmarks read
 * as the document's table of contents.
 */
const Chapter = ({
  id,
  title,
  href,
  linkLabel,
  className,
  children,
}: {
  id: string
  title: string
  href?: string
  linkLabel: string
  className?: string
  children: React.ReactNode
}) => (
  <DashCard as="section" aria-labelledby={id} className={className}>
    <DashCardHeader
      id={id}
      title={title}
      action={href ? <SeeAll href={href} label={linkLabel} /> : undefined}
    />
    {children}
  </DashCard>
)

export const SummaryReport = async () => {
  const [t, tCat, locale, supabase] = await Promise.all([
    getTranslations("property.reports"),
    getTranslations("property.expenses.category"),
    resolveLocale(),
    createServerSupabase(),
  ])

  const window = expenseWindow()

  const [metrics, queue, expenses, rentRoll, vacancy, cheques] = await Promise.all([
    getDashboardMetrics(supabase),
    // A nicety: a queue failure costs the overdue caption and the maintenance
    // chapter's count, never the report.
    getTaskQueue(supabase, { isManager: true }).catch((): QueueRow[] => []),
    loadExpenseSummary(supabase, { from: window.from, to: window.to }),
    loadRentRoll(supabase, {}),
    loadVacancy(supabase, {}),
    loadChequeRegister(supabase, {}),
  ])

  const money = (v: number | string) => formatMoney(v, locale)
  const pct = (v: number) => formatPercent(v, locale)
  const monthYear = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return new Intl.DateTimeFormat(
      locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
      { month: "long", year: "numeric" }
    ).format(d)
  }

  // ── the shapes, exactly as the PDF route builds them ───────────────────────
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

  /* `share` is each category's slice of the window's total — the very thing
     the panel's stacked bar draws, formatted through the one percent path so
     the mark and the words state the same figure. Same derivation as the
     landing band's, because both feed the same shared panel. */
  const expenseTotalBaisa = expenses.totals.amountBaisa
  const expenseRows = expenses.byCategory.map((g) => ({
    key: g.key,
    label: tCat.has(g.key) ? tCat(g.key) : g.key,
    count: g.count,
    amountBaisa: g.amountBaisa,
    amount: money(g.amountBaisa),
    share:
      expenseTotalBaisa > 0
        ? pct(Math.round((g.amountBaisa / expenseTotalBaisa) * 100))
        : "",
  }))

  const overdue = queue.find((r) => r.key === "overdue_rent")
  const maintenance = queue.find((r) => r.key === "maintenance_open")

  // The precompute orders collections_series oldest-first (migration 0016), so
  // the last entry is the current month.
  const thisMonth = collections.at(-1)
  const expectedThisMonth = thisMonth?.expectedBaisa ?? 0
  const collectedThisMonth = thisMonth?.collectedBaisa ?? 0
  const collectedPercent =
    expectedThisMonth > 0
      ? Math.min(100, Math.round((collectedThisMonth / expectedThisMonth) * 100))
      : null

  const outstandingBaisa = metrics ? Number(metrics.outstandingBaisa) : 0
  const overdueBaisa = overdue?.totalBaisa ?? 0
  const overdueCount = overdue?.count ?? 0

  const occupiedUnits = metrics?.occupiedUnits ?? 0
  const vacantUnits = Math.max(0, (metrics?.totalUnits ?? 0) - occupiedUnits)

  const contractedRent = rentRoll.totals.contractedRentBaisa
  const marketRent = rentRoll.totals.marketRentBaisa
  const ofMarketPercent =
    marketRent > 0 ? Math.round((contractedRent / marketRent) * 100) : null

  // Collections totals for the table's ruled foot: the sum of what the chart
  // draws, so the figure under the column IS the column.
  const expectedTotal = collections.reduce((sum, p) => sum + p.expectedBaisa, 0)
  const collectedTotal = collections.reduce((sum, p) => sum + p.collectedBaisa, 0)
  const rateOf = (collected: number, expected: number) =>
    expected > 0 ? pct(Math.round((collected / expected) * 100)) : NONE

  /* Per-building occupancy from the rent roll's own rows — occupied is "holds
     a live contract", the one canonical rule, so these rails can never
     disagree with the vacancy report beside them. Same reduce the PDF route
     runs, for the same reason. */
  const byBuilding = new Map<string, { name: string; occupied: number; total: number }>()
  for (const row of rentRoll.rows) {
    const name =
      displayName(row.buildingNameEn, row.buildingNameAr, locale) ||
      t("unassignedBuilding")
    const entry = byBuilding.get(row.buildingId) ?? { name, occupied: 0, total: 0 }
    entry.total += 1
    if (row.contractNumber !== null) entry.occupied += 1
    byBuilding.set(row.buildingId, entry)
  }
  const buildings = [...byBuilding.values()].sort((a, b) =>
    a.name.localeCompare(b.name, locale)
  )

  const chequeParts = cheques.groups.map((g, index) => ({
    key: g.status,
    value: g.countInGroup,
    fill: seriesSoft(index),
  }))

  const num = (text: string): SummaryCell => ({ text, numeric: true })

  return (
    <div className="flex flex-col gap-6">
      {/* THE CONTEXT LINE, exactly the <dl> every report page prints under its
          filter bar — and the same two facts the PDF stamps in its meta block,
          so the reader can tell at a glance which portfolio and which day the
          figures below belong to. It stands in for a filter bar here on
          purpose; see the scope note in the file header. */}
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
        <div className="flex gap-1.5">
          <dt>{t("meta.scope")}:</dt>
          <dd className="text-foreground">{t("meta.allBuildings")}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>{t("meta.preparedOn")}:</dt>
          <dd className="numeric text-foreground">{formatDate(new Date(), locale)}</dd>
        </div>
      </dl>

      <section
        aria-label={t("summary.regionLabel")}
        className="flex flex-col gap-6"
      >
        {/* ── 1 · the portfolio headline ─────────────────────────────────── */}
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
                    : t("overview.headline.ofExpected", { percent: pct(collectedPercent) })
                }
                graphic={
                  expectedThisMonth > 0 ? (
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
                value={occupancyNow === null ? NONE : pct(occupancyNow)}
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
                : t("overview.headline.ofMarket", { percent: pct(ofMarketPercent) })
            }
            graphic={
              marketRent > 0 ? (
                <Meter
                  value={contractedRent}
                  total={marketRent}
                  className={seriesSoftFill(3)}
                />
              ) : undefined
            }
          />
        </div>

        {/* ── 2 · collections: the trend, then the months themselves ──────── */}
        <Chapter
          id="summary-collections"
          title={t("overview.collections.title")}
          href="/reports/collections"
          linkLabel={t("overview.open")}
          className="gap-4 p-6"
        >
          {collections.length === 0 || !metrics ? (
            <EmptyNote>{t("overview.empty")}</EmptyNote>
          ) : (
            <>
              <Stat
                value={money(metrics.collectedThisMonthBaisa)}
                label={t("overview.collections.statLabel")}
              />
              {/* 220 and 170 below are not taste, they are a CONTRACT: the
                  lazy boundary (overview/charts-lazy.tsx) reserves a fixed
                  skeleton height per chart, and a `loading` component cannot
                  read the props the real chart will get. Mounting either chart
                  at some other height here would buy a frame of reflow on this
                  page and make the band's numbers a lie. Both surfaces mount
                  at the same heights so one set of reservations stays true. */}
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
              {/* The numbers the chart draws, on screen rather than sr-only:
                  this is a report, and a report states its figures. */}
              <SummaryTable
                caption={t("summary.tables.collections")}
                columns={[
                  { label: t("cols.month") },
                  { label: t("cols.expected"), align: "end" },
                  { label: t("cols.collected"), align: "end" },
                  { label: t("cols.rate"), align: "end", hide: "sm" },
                ]}
                rows={collections.map((p) => [
                  { text: monthYear(p.month) },
                  num(money(p.expectedBaisa)),
                  num(money(p.collectedBaisa)),
                  num(rateOf(p.collectedBaisa, p.expectedBaisa)),
                ])}
                total={[
                  { text: t("totalsRow") },
                  num(money(expectedTotal)),
                  num(money(collectedTotal)),
                  num(rateOf(collectedTotal, expectedTotal)),
                ]}
              />
              <p className="text-2xs text-tertiary-foreground">{t("notes.collections")}</p>
            </>
          )}
        </Chapter>

        {/* ── 3 and 4 · the expense mix beside the occupancy trend, the pair
             the PDF prints side by side on its second block. ──────────────── */}
        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2 xl:items-stretch">
          <Chapter
            id="summary-expenses"
            title={t("overview.expenses.title")}
            href={`/reports/expense-summary?from=${window.from}&to=${window.to}`}
            linkLabel={t("overview.open")}
            className="gap-4 p-6"
          >
            <p className="-mt-2 text-2xs text-tertiary-foreground">
              {t("overview.expenses.windowNote")}
            </p>
            {expenseRows.length === 0 ? (
              <EmptyNote>{t("empty.expenseSummary")}</EmptyNote>
            ) : (
              <>
                {/* The panel owns its own headline (founder, an earlier
                    round): total, the stacked composition, a row per category
                    with its share. Its two grey footnotes are gone this round
                    — the props and their message keys with them — so the two
                    lines are dropped here rather than left pointing at keys
                    that no longer exist. The ruled table below still carries
                    the counts, exactly as the cheque chapter pairs its bar
                    with its own table. */}
                <ExpenseMix
                  rows={expenseRows}
                  ariaLabel={t("overview.expenses.aria")}
                  total={{
                    value: money(expenseTotalBaisa),
                    label: t("overview.expenses.totalLabel"),
                  }}
                />
                <SummaryTable
                  caption={t("summary.tables.expenses")}
                  columns={[
                    { label: t("cols.category") },
                    { label: t("cols.count"), align: "end", hide: "sm" },
                    { label: t("cols.amount"), align: "end" },
                  ]}
                  rows={expenseRows.map((r) => [
                    { text: r.label },
                    num(String(r.count)),
                    num(r.amount),
                  ])}
                  total={[
                    { text: t("totalsRow") },
                    num(String(expenses.totals.count)),
                    num(money(expenses.totals.amountBaisa)),
                  ]}
                />
              </>
            )}
          </Chapter>

          <Chapter
            id="summary-occupancy"
            title={t("overview.occupancy.title")}
            href="/reports/vacancy"
            linkLabel={t("overview.open")}
            className="gap-4 p-6"
          >
            {occupancy.length === 0 || !metrics ? (
              <EmptyNote>{t("overview.empty")}</EmptyNote>
            ) : (
              <>
                {occupancyNow !== null && (
                  <Stat
                    value={pct(occupancyNow)}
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
                <SummaryTable
                  caption={t("summary.tables.occupancy")}
                  columns={[
                    { label: t("cols.month") },
                    { label: t("overview.occupancy.series"), align: "end" },
                  ]}
                  rows={occupancy.map((p) => [
                    { text: monthYear(p.month) },
                    num(pct(p.occupancyPercent)),
                  ])}
                />
                {metrics.occupancySeriesApproximated && (
                  <p className="text-2xs text-tertiary-foreground">
                    {t("overview.occupancy.derivedNote")}
                  </p>
                )}
              </>
            )}
          </Chapter>
        </div>

        {/* ── 5 · occupancy by building ──────────────────────────────────── */}
        {buildings.length > 0 && (
          <Chapter
            id="summary-by-building"
            title={`${t("overview.occupancy.title")} · ${t("sections.byBuilding")}`}
            href="/reports/rent-roll"
            linkLabel={t("overview.open")}
            className="gap-4 p-6"
          >
            {/* The PDF's own rail row, as a real table: the rail rides UNDER
                the building's name inside its cell, so the mark sits with the
                thing it measures and the figures keep their own columns. The
                rail is decorative; occupied, units and the percentage are all
                spelled out beside it. */}
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">{t("summary.tables.byBuilding")}</caption>
              <thead className="border-b border-hairline text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-2 pe-2 text-start font-medium">
                    {t("cols.building")}
                  </th>
                  <th scope="col" className="px-2 py-2 text-end font-medium">
                    {t("figures.occupied")}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-2 py-2 text-end font-medium sm:table-cell"
                  >
                    {t("figures.units")}
                  </th>
                  <th scope="col" className="py-2 ps-2 text-end font-medium">
                    {t("overview.occupancy.series")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* Keyed on the index too: two buildings may legitimately
                    carry the same display name in one portfolio, and a
                    duplicate React key silently drops a row of a report. */}
                {buildings.map((b, bi) => (
                  <tr
                    key={`${bi}-${b.name}`}
                    className="border-b border-hairline last:border-0"
                  >
                    <td className="py-2.5 pe-2 align-top">
                      <span className="flex min-w-0 flex-col gap-1.5">
                        <span className="truncate text-foreground" title={b.name}>
                          {b.name}
                        </span>
                        <Meter
                          value={b.occupied}
                          total={b.total}
                          className={seriesSoftFill(2)}
                        />
                      </span>
                    </td>
                    <td className="numeric px-2 py-2.5 text-end align-top tabular-nums">
                      {b.occupied}
                    </td>
                    <td className="numeric hidden px-2 py-2.5 text-end align-top tabular-nums sm:table-cell">
                      {b.total}
                    </td>
                    <td className="numeric py-2.5 ps-2 text-end align-top tabular-nums">
                      {b.total > 0 ? pct(Math.round((b.occupied / b.total) * 100)) : NONE}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Chapter>
        )}

        {/* ── 6 · the cheque pipeline ─────────────────────────────────────── */}
        <Chapter
          id="summary-cheques"
          title={t("overview.cheques.title")}
          href="/reports/cheque-register"
          linkLabel={t("overview.open")}
          className="gap-4 p-6"
        >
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
              <SeriesLegend
                rows={cheques.groups.map((g) => ({
                  key: g.status,
                  count: String(g.countInGroup),
                  label: t(`chequeStatus.${g.status}`),
                  amount: money(g.amountBaisa),
                }))}
              />
              <SummaryTable
                caption={t("summary.tables.cheques")}
                columns={[
                  { label: t("cols.status") },
                  { label: t("cols.count"), align: "end" },
                  { label: t("cols.amount"), align: "end" },
                ]}
                rows={cheques.groups.map((g) => [
                  { text: t(`chequeStatus.${g.status}`) },
                  num(String(g.countInGroup)),
                  num(money(g.amountBaisa)),
                ])}
                total={[
                  { text: t("totalsRow") },
                  num(String(cheques.totals.count)),
                  num(money(cheques.totals.amountBaisa)),
                ]}
              />
            </>
          )}
        </Chapter>

        {/* ── 7 · rent roll totals, in the figure band the report opened with.
             Top-level planes rather than a card, exactly as report-view.tsx
             lays out a report's key figures under a quiet heading. ───────── */}
        <section aria-labelledby="summary-rent-roll" className="flex flex-col gap-2">
          <h2
            id="summary-rent-roll"
            className="px-1 text-2xs font-medium text-tertiary-foreground"
          >
            {t("hub.rentRoll.title")}
          </h2>
          <FigureBand
            figures={[
              { label: t("figures.units"), value: String(rentRoll.totals.unitCount) },
              {
                label: t("figures.occupied"),
                value: String(rentRoll.totals.occupiedCount),
              },
              { label: t("figures.vacant"), value: String(rentRoll.totals.vacantCount) },
              { label: t("figures.contractedRent"), value: money(contractedRent) },
              {
                label: t("figures.lostRevenue"),
                value: money(vacancy.totals.lostRevenueBaisa),
              },
            ]}
          />
        </section>

        {/* ── 8 · what the portfolio is losing, and what it owes itself ───── */}
        <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 md:items-stretch">
          <Chapter
            id="summary-vacancy-cost"
            title={t("overview.vacancyCost.title")}
            href="/reports/vacancy"
            linkLabel={t("overview.open")}
            className="gap-4 p-6"
          >
            {vacancy.totals.vacantCount === 0 ? (
              <EmptyNote>{t("empty.vacancy")}</EmptyNote>
            ) : (
              /* Visuals-first since round 10, and the SAME shared body the
                 landing band draws (VacancyCost), so the two surfaces cannot
                 disagree: headline figure, the slim vacant-share bar, two
                 compact label-and-figure lines, and the formula behind a
                 quiet ⓘ instead of a sentence in the card. */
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
                /* The rent roll already counts every unit for chapter 7, so
                   the share bar rides the same total the page prints. */
                share={{
                  vacant: vacancy.totals.vacantCount,
                  total: rentRoll.totals.unitCount,
                }}
              />
            )}
          </Chapter>

          {/* Maintenance is the one chapter the PDF does not carry, and the
              founder asked the screen for it: the open workload behind the
              money. It rides the SAME live queue row the dashboard's task
              queue already reads (maintenance_open counts open, assigned and
              in progress), so it is a read this page was making anyway. */}
          <Chapter
            id="summary-maintenance"
            title={t("summary.maintenance.title")}
            href={maintenance?.href ?? undefined}
            linkLabel={t("summary.maintenance.open")}
            className="gap-4 p-6"
          >
            {!maintenance || maintenance.count === 0 ? (
              <EmptyNote>{t("summary.maintenance.empty")}</EmptyNote>
            ) : (
              /* The count IS the figure, so the label under it names the
                 thing rather than repeating the number. */
              <Stat
                value={String(maintenance.count)}
                label={t("summary.maintenance.openLabel")}
              />
            )}
          </Chapter>
        </div>
      </section>
    </div>
  )
}
