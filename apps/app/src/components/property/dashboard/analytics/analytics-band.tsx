import { getTranslations } from "next-intl/server"

import { resolveLocale } from "@/i18n/locale"
import type { Locale } from "@/i18n/config"
import { formatBaisa, formatMoney, formatPercent } from "@/lib/format"
import { loadExpenseSummary } from "@/lib/reports/queries/expense-summary"
import { createServerSupabase } from "@/lib/supabase/server"

import { DashCard, DashCardHeader, SeeAll } from "../shell/card"
// One request-scoped read of the aggregate layer (§13), shared by both cards.
import { getAnalyticsCached } from "./cached"
import { OccupancyChart } from "./charts-lazy"
import {
  CollectionsChart,
  type CollectionsBar,
  type CollectionsScale,
} from "./collections-chart"
import { Donut, type DonutSlice } from "./donut"
import { DEFAULT_PERIOD, resolvePeriod } from "../shell/period"
import type { DashboardFilters } from "./types"

/**
 * THE ANALYTICS (§8.1 Band 3), manager+ only — the page mounts these for
 * managers and owners alone, and the reads they make return a staff session
 * nothing at RLS besides (the precompute row, and expenses under 0006).
 *
 * TWO EXPORTS, BECAUSE THE FOUNDER'S LAYOUT SEPARATES THEM:
 *
 *   AnalyticsCharts  the reference's ROW 2 — the bar chart (816) beside the
 *                    COST-BREAKDOWN donut (408): the expense mix by category,
 *                    the same query the expense-summary report page runs, over
 *                    the dashboard's own filter window. It emits its two cards
 *                    as SIBLINGS, not a wrapper: `<Suspense>` renders no DOM,
 *                    so they land directly in the page's three-column grid and
 *                    take their own spans.
 *   OccupancyCard    the occupancy trend, which the reference's three rows have
 *                    no slot for and which is not therefore deleted: it keeps
 *                    its query and its figures, mountable below the rows.
 *
 * Each chart is paired with a visually-hidden data table carrying its exact
 * figures, rendered on the server, so the numbers are reachable by a screen
 * reader and by anyone the colour does not reach — the charts themselves stay
 * decorative.
 */

/* A visually-hidden table carrying a chart's exact figures. */
const DataTable = ({
  caption,
  head,
  rows,
}: {
  caption: string
  head: string[]
  rows: string[][]
}) => (
  /* block, not the bare sr-only: a display:table box cannot be clamped below
     its min-content width, and sr-only's own white-space:nowrap makes that the
     full unwrapped row — so this "hidden" table stayed 367px wide and pushed
     the PAGE sideways at 390px. `block` lets the clamp bite. Screen readers
     still get the table semantics from the role attributes below. */
  <table role="table" className="sr-only block">
    <caption>{caption}</caption>
    <thead>
      <tr>
        {head.map((h) => (
          <th key={h} scope="col">
            {h}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((r, i) => (
        <tr key={i}>
          {r.map((cell, j) =>
            j === 0 ? (
              <th key={j} scope="row">
                {cell}
              </th>
            ) : (
              <td key={j}>{cell}</td>
            )
          )}
        </tr>
      ))}
    </tbody>
  </table>
)

const EmptyNote = ({ children }: { children: React.ReactNode }) => (
  <p className="py-8 text-center text-base text-muted-foreground">{children}</p>
)

/**
 * A plot ceiling a person would have chosen: the smallest round number at or
 * above the tallest column, so the gridlines land on figures that can be read
 * rather than on 37,412. Thirds of it are the design's four rules.
 */
const niceCeiling = (max: number): number => {
  if (!Number.isFinite(max) || max <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(max))
  const steps = [1, 1.5, 2, 3, 4, 5, 6, 8, 10]
  const scaled = max / magnitude
  const step = steps.find((s) => scaled <= s) ?? 10
  return step * magnitude
}

/**
 * Every string these cards render, formatted once, in one place. The app's own
 * money formatter, never a hand-suffixed figure: the tables and tooltips read
 * exactly like every money column in the product (§7).
 */
const formatters = (locale: Locale) => {
  const localeTag = locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB"
  const numberTag = locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM"

  return {
    money: (v: number | string) => formatMoney(v, locale),
    /** The amount without its currency, for a legend whose ring names it. */
    figure: (v: number | string) => formatBaisa(v, locale),
    monthShort: (iso: string) => {
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return iso
      return new Intl.DateTimeFormat(localeTag, { month: "short" }).format(d)
    },
    monthYear: (iso: string) => {
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return iso
      return new Intl.DateTimeFormat(localeTag, {
        month: "long",
        year: "numeric",
      }).format(d)
    },
    /* Axis ticks are labels, not ledger figures: a compact "OMR 12K" reads at a
       glance where "OMR 12,450.000" would collide with its neighbour. The exact
       amounts are in the tooltip and in the table below, both through formatMoney. */
    compactOmr: (baisa: number) =>
      new Intl.NumberFormat(numberTag, {
        style: "currency",
        currency: "OMR",
        currencyDisplay: "code",
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(baisa / 1000),
    /* The same compaction with the currency lifted off it, for the donut's
       centre, which puts the unit on its own line. */
    compactFigure: (baisa: number) =>
      new Intl.NumberFormat(numberTag, {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(baisa / 1000),
    /* The code is read out of Intl rather than typed here, so it stays whatever
       the money formatter says. */
    currencyUnit:
      new Intl.NumberFormat(numberTag, {
        style: "currency",
        currency: "OMR",
        currencyDisplay: "code",
      })
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value ?? "OMR",
  }
}

/* ── ROW 2 · the bar chart beside the donut ──────────────────────────────── */

export const AnalyticsCharts = async ({ filters }: { filters: DashboardFilters }) => {
  const [t, tCat, locale, supabase] = await Promise.all([
    getTranslations("property.dashboard.charts"),
    getTranslations("property.expenses.category"),
    resolveLocale(),
    createServerSupabase(),
  ])
  /* The page always resolves the filters to a concrete window, but the type
     leaves from/to optional — a caller that omits them gets the default
     period's window rather than an unbounded expense scan. */
  const window =
    filters.from && filters.to
      ? { from: filters.from, to: filters.to }
      : resolvePeriod(DEFAULT_PERIOD)
  const [data, expenses] = await Promise.all([
    getAnalyticsCached(filters.from, filters.to, filters.building),
    // The SAME query the expense-summary report page runs (§13: no new
    // aggregates), narrowed by the dashboard's own building filter and window.
    loadExpenseSummary(supabase, {
      from: window.from,
      to: window.to,
      building: filters.building || null,
    }),
  ])
  const f = formatters(locale)

  // ── the bar chart ─────────────────────────────────────────────────────────
  const thisMonthKey = data.collections.at(-1)?.month ?? null
  const bars: CollectionsBar[] = data.collections.map((p) => ({
    key: p.month,
    short: f.monthShort(p.month),
    long: f.monthYear(p.month),
    expected: Number(p.expectedBaisa),
    collected: Number(p.collectedBaisa),
    expectedText: `${t("expected")}: ${f.money(p.expectedBaisa)}`,
    collectedText: `${t("collected")}: ${f.money(p.collectedBaisa)}`,
    current: p.month === thisMonthKey,
  }))

  /* One scale per offered range, computed here, so the gridlines a reader sees
     always belong to the months they are looking at. Four rules, top to bottom,
     exactly as the design draws them. */
  const scaleFor = (months: number): CollectionsScale => {
    const slice = bars.slice(Math.max(0, bars.length - months))
    const ceiling = niceCeiling(
      Math.max(0, ...slice.map((b) => Math.max(b.expected, b.collected)))
    )
    return {
      months: months as 6 | 12,
      ceiling,
      ticks: [1, 2 / 3, 1 / 3, 0].map((x) => f.compactOmr(ceiling * x)),
    }
  }
  const scales = bars.length > 6 ? [scaleFor(6), scaleFor(12)] : [scaleFor(12)]

  // ── the donut: the COST BREAKDOWN, the expense mix by category ────────────
  const costs = expenses.byCategory
    .map((g) => ({
      id: g.key,
      // The category enum, localised the way every expense surface localises
      // it; an unknown value (a future category this build has no string for)
      // shows its raw key rather than throwing the card away.
      name: tCat.has(g.key) ? tCat(g.key) : g.key,
      value: g.amountBaisa,
    }))
    .filter((g) => g.value > 0)

  // byCategory arrives sorted largest-first from the query.
  const costTotal = costs.reduce((sum, g) => sum + g.value, 0)
  /* Three named arcs and one honest remainder: the fourth arc is never a
     category, it is however many are left, and the centred total still counts
     every one of them. */
  const head = costs.slice(0, 3)
  const tail = costs.slice(3)
  const tailTotal = tail.reduce((sum, g) => sum + g.value, 0)
  const slices: DonutSlice[] = [
    ...head.map((g) => ({
      key: g.id,
      label: g.name,
      value: g.value,
      // bare figures: the ring states the currency, and the "OMR " on every
      // line was what left the names no room on a laptop (founder, 2026-10-02)
      valueText: f.figure(g.value),
    })),
    ...(tail.length > 0
      ? [
          {
            key: "other",
            label: t("otherCategories", { count: tail.length, n: String(tail.length) }),
            value: tailTotal,
            valueText: f.figure(tailTotal),
          },
        ]
      : []),
  ]

  return (
    <>
      {/* THE BAR CHART — 816 of the row's 1236, as the design draws it. Its
          header row belongs to the chart itself: the period selector lives at
          the title's inline-end and is client state. */}
      <DashCard
        as="section"
        aria-labelledby="collections-heading"
        className="gap-3 p-4 lg:min-h-0 xl:col-span-2"
      >
        {bars.length === 0 ? (
          <>
            <DashCardHeader id="collections-heading" title={t("collectionsTitle")} />
            <EmptyNote>{t("empty")}</EmptyNote>
          </>
        ) : (
          <>
            <CollectionsChart
              title={t("collectionsTitle")}
              headingId="collections-heading"
              bars={bars}
              scales={scales}
              labels={{
                collected: t("collected"),
                expected: t("expected"),
                range6: t("range6"),
                range12: t("range12"),
                rangeLabel: t("rangeLabel"),
                inProgress: t("monthInProgress"),
                summary: t("collectionsSummary", { count: String(bars.length) }),
              }}
            />
            <DataTable
              caption={t("collectionsTableCaption")}
              head={[t("monthColumn"), t("expected"), t("collected")]}
              rows={data.collections.map((p) => [
                f.monthYear(p.month),
                f.money(p.expectedBaisa),
                f.money(p.collectedBaisa),
              ])}
            />
          </>
        )}
      </DashCard>

      {/* THE COST-BREAKDOWN DONUT — the remaining 408, beside it. "See
          details" opens the expense-summary report over the same window, which
          is where the tax and billable-to-owner splits live. */}
      {/* p-5 evenly now (founder note 32): the px-4 squeeze bought the ring
          8px it no longer needs — the uncramped donut spreads ring and ledger
          across the card, and even padding is part of the whitespace reading
          as designed rather than saved. */}
      <DashCard as="section" aria-labelledby="cost-heading" className="gap-3 p-4">
        <DashCardHeader
          id="cost-heading"
          title={t("costTitle")}
          action={
            slices.length > 0 ? (
              <SeeAll
                href={`/reports/expense-summary?from=${window.from}&to=${window.to}`}
                label={t("seeDetails")}
              />
            ) : undefined
          }
        />
        {slices.length === 0 ? (
          <EmptyNote>{t("empty")}</EmptyNote>
        ) : (
          <>
            <Donut
              slices={slices}
              total={f.compactFigure(costTotal)}
              totalUnit={f.currencyUnit}
              totalExact={f.figure(costTotal)}
              totalLabel={t("costTotalLabel")}
              summaryLabel={t("costSummary", { count: String(costs.length) })}
            />
            <DataTable
              caption={t("costTableCaption")}
              head={[t("categoryColumn"), t("amountColumn")]}
              rows={costs.map((g) => [g.name, f.money(g.value)])}
            />
          </>
        )}
      </DashCard>
    </>
  )
}

/** Suspense fallback: the same two cards, in the same two spans. */
export const AnalyticsChartsSkeleton = () => (
  <>
    {["xl:col-span-2", ""].map((span, i) => (
      <div
        key={i}
        aria-hidden
        className={`flex animate-pulse flex-col gap-4.5 rounded-card bg-card p-6 ${span}`}
      >
        <div className="h-5 w-48 max-w-full rounded bg-muted" />
        <div className="h-60 w-full rounded bg-muted" />
      </div>
    ))}
  </>
)

/* ── the occupancy trend, below the founder's three rows ─────────────────── */

export const OccupancyCard = async ({
  filters,
  className,
}: {
  filters: DashboardFilters
  className?: string
}) => {
  const [t, locale] = await Promise.all([
    getTranslations("property.dashboard.charts"),
    resolveLocale(),
  ])
  const data = await getAnalyticsCached(filters.from, filters.to, filters.building)
  const f = formatters(locale)

  const occupancy = data.occupancy.points
  const occupancySourceNote =
    data.occupancy.source === "snapshot"
      ? t("occupancySourceSnapshot")
      : t("occupancySourceDerived")

  return (
    <DashCard as="section" aria-labelledby="occupancy-heading" className={className}>
      <DashCardHeader id="occupancy-heading" title={t("occupancyTitle")} />
      {occupancy.length === 0 ? (
        <EmptyNote>{t("occupancyNeedsHistory")}</EmptyNote>
      ) : (
        <>
          <OccupancyChart
            data={occupancy}
            seriesLabel={t("occupancySeries")}
            ariaLabel={t("occupancySummary", { count: String(occupancy.length) })}
          />
          <DataTable
            caption={t("occupancyTableCaption")}
            head={[t("monthColumn"), t("occupancySeries")]}
            rows={occupancy.map((p) => [
              f.monthYear(p.month),
              formatPercent(p.occupancyPercent, locale),
            ])}
          />
          <p className="text-2xs text-tertiary-foreground">
            {occupancySourceNote}
            {occupancy.length < 2 ? ` ${t("occupancyThinHistory")}` : ""}
          </p>
        </>
      )}
    </DashCard>
  )
}

/** Suspense fallback, at the card's resting height, so nothing jumps. */
export const OccupancyCardSkeleton = ({ className }: { className?: string }) => (
  <div
    aria-hidden
    className={`flex animate-pulse flex-col gap-4.5 rounded-card bg-card p-6 ${
      className ?? ""
    }`}
  >
    <div className="h-5 w-48 max-w-full rounded bg-muted" />
    <div className="h-50 w-full rounded bg-muted" />
  </div>
)
