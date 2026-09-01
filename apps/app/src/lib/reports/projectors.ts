import type { Locale } from "@/i18n/config"
import { displayName, formatDate, formatMoney, formatPercent } from "@/lib/format"

import type { Period } from "./period"
import type { ReportStrings } from "./strings"
import {
  type ReportCell,
  type ReportColumn,
  type ReportModel,
  type ReportSection,
  count,
  money,
  txt,
} from "./model"
import type { RentRollData } from "./queries/rent-roll"
import type { CollectionsData } from "./queries/collections"
import type { VacancyData } from "./queries/vacancy"
import type { ChequeRegisterData } from "./queries/cheque-register"
import type { ExpenseSummaryData } from "./queries/expense-summary"

/**
 * The pure projection layer: each report's typed rows, plus the reader's strings
 * and locale, become the neutral ReportModel the three renderers share. Keeping
 * this pure and shared is what makes a report reconcile, the screen, the PDF and
 * the sheet read the same cells and the same totals because they are computed
 * exactly once, here.
 */

export type ReportKey =
  | "rent-roll"
  | "collections"
  | "vacancy"
  | "cheque-register"
  | "expense-summary"

export type ProjectContext = {
  /** Resolved building name when scoped to one, else null (whole portfolio). */
  buildingName: string | null
  /** The report period, for the reports that take one; null otherwise. */
  period: Period | null
  /** The instant the report was prepared, ISO. */
  nowIso: string
}

const meta = (s: ReportStrings, locale: Locale, ctx: ProjectContext) => {
  const rows = [
    { label: s.meta.scope, value: ctx.buildingName ?? s.meta.allBuildings },
    {
      label: s.meta.preparedOn,
      value: formatDate(ctx.nowIso, locale),
    },
  ]
  if (ctx.period) {
    rows.unshift({
      label: s.meta.period,
      value: `${formatDate(ctx.period.from, locale)} – ${formatDate(ctx.period.to, locale)}`,
    })
  }
  return rows
}

const rate = (collected: number, expected: number, locale: Locale): ReportCell => {
  const pct = expected > 0 ? (collected / expected) * 100 : 0
  return { text: formatPercent(pct, locale, 0), num: Math.round(pct) }
}

// ── rent roll ────────────────────────────────────────────────────────────────

const projectRentRoll = (
  data: RentRollData,
  s: ReportStrings,
  locale: Locale,
  ctx: ProjectContext
): ReportModel => {
  const columns: ReportColumn[] = [
    { label: s.cols("building"), align: "start", weight: 2.2 },
    { label: s.cols("unit"), align: "start", weight: 1 },
    { label: s.cols("type"), align: "start", weight: 1.2 },
    { label: s.cols("tenant"), align: "start", weight: 2.4 },
    { label: s.cols("contract"), align: "start", weight: 1.6 },
    { label: s.cols("term"), align: "start", weight: 2.4 },
    { label: s.cols("rent"), align: "end", weight: 1.6 },
    { label: s.cols("frequency"), align: "start", weight: 1.3 },
    { label: s.cols("status"), align: "start", weight: 1.2 },
  ]

  const rows: ReportCell[][] = data.rows.map((r) => {
    const occupied = r.contractNumber !== null
    const term =
      r.startDate && r.endDate
        ? `${formatDate(r.startDate, locale)} – ${formatDate(r.endDate, locale)}`
        : "–"
    return [
      txt(displayName(r.buildingNameEn, r.buildingNameAr, locale)),
      txt(r.unitNumber),
      txt(s.unitType(r.type)),
      occupied ? txt(displayName(r.tenantNameEn, r.tenantNameAr, locale)) : txt(s.vacantTenant, true),
      txt(r.contractNumber ?? "–", !occupied),
      txt(term, !occupied),
      occupied ? money(r.rentBaisa, locale) : txt("–", true),
      occupied ? txt(s.frequency(r.paymentFrequency ?? "")) : txt("–", true),
      txt(s.unitStatus(r.status), true),
    ]
  })

  const total: ReportCell[] = [
    txt(s.totalsRow),
    txt(""),
    txt(""),
    txt(""),
    txt(""),
    txt(""),
    money(data.totals.contractedRentBaisa, locale),
    txt(""),
    txt(""),
  ]

  const section: ReportSection = {
    columns,
    rows,
    total,
    emptyText: s.empty("rent-roll"),
  }

  return {
    key: "rent-roll",
    title: s.reportTitle("rent-roll"),
    meta: meta(s, locale, ctx),
    keyFigures: [
      { label: s.figure("units"), value: String(data.totals.unitCount) },
      { label: s.figure("occupied"), value: String(data.totals.occupiedCount) },
      { label: s.figure("vacant"), value: String(data.totals.vacantCount) },
      { label: s.figure("contractedRent"), value: formatMoney(data.totals.contractedRentBaisa, locale) },
    ],
    sections: [section],
  }
}

// ── collections ──────────────────────────────────────────────────────────────

const projectCollections = (
  data: CollectionsData,
  s: ReportStrings,
  locale: Locale,
  ctx: ProjectContext
): ReportModel => {
  const buildSection = (
    heading: string,
    firstCol: string,
    buckets: { label: string; expectedBaisa: number; collectedBaisa: number }[]
  ): ReportSection => {
    const columns: ReportColumn[] = [
      { label: firstCol, align: "start", weight: 2 },
      { label: s.cols("expected"), align: "end", weight: 1.4 },
      { label: s.cols("collected"), align: "end", weight: 1.4 },
      { label: s.cols("rate"), align: "end", weight: 1 },
    ]
    const rows = buckets.map((b) => [
      txt(b.label),
      money(b.expectedBaisa, locale),
      money(b.collectedBaisa, locale),
      rate(b.collectedBaisa, b.expectedBaisa, locale),
    ])
    const total: ReportCell[] = [
      txt(s.totalsRow),
      money(data.totals.expectedBaisa, locale),
      money(data.totals.collectedBaisa, locale),
      rate(data.totals.collectedBaisa, data.totals.expectedBaisa, locale),
    ]
    return { heading, columns, rows, total, emptyText: s.empty("collections") }
  }

  const outstanding = data.totals.expectedBaisa - data.totals.collectedBaisa

  return {
    key: "collections",
    title: s.reportTitle("collections"),
    meta: meta(s, locale, ctx),
    keyFigures: [
      { label: s.figure("totalExpected"), value: formatMoney(data.totals.expectedBaisa, locale) },
      { label: s.figure("totalCollected"), value: formatMoney(data.totals.collectedBaisa, locale) },
      {
        label: s.figure("collectionRate"),
        value: formatPercent(
          data.totals.expectedBaisa > 0
            ? (data.totals.collectedBaisa / data.totals.expectedBaisa) * 100
            : 0,
          locale,
          0
        ),
      },
      { label: s.figure("outstanding"), value: formatMoney(outstanding, locale) },
    ],
    sections: [
      buildSection(s.section("byMonth"), s.cols("month"), data.byMonth),
      buildSection(s.section("byBuilding"), s.cols("building"), data.byBuilding),
    ],
    note: s.note("collections"),
  }
}

// ── vacancy ──────────────────────────────────────────────────────────────────

const projectVacancy = (
  data: VacancyData,
  s: ReportStrings,
  locale: Locale,
  ctx: ProjectContext
): ReportModel => {
  // Status is a DISPLAY column only (why a unit stands empty: reserved, under
  // maintenance) — membership in this report is decided by the canonical
  // no-live-contract rule in the query, never by this column.
  const columns: ReportColumn[] = [
    { label: s.cols("building"), align: "start", weight: 2.2 },
    { label: s.cols("unit"), align: "start", weight: 1 },
    { label: s.cols("type"), align: "start", weight: 1.2 },
    { label: s.cols("status"), align: "start", weight: 1.2 },
    { label: s.cols("vacantSince"), align: "start", weight: 1.6 },
    { label: s.cols("daysVacant"), align: "end", weight: 1.1 },
    { label: s.cols("marketRent"), align: "end", weight: 1.6 },
    { label: s.cols("lostRevenue"), align: "end", weight: 1.6 },
  ]

  const rows: ReportCell[][] = data.rows.map((r) => [
    txt(displayName(r.buildingNameEn, r.buildingNameAr, locale)),
    txt(r.unitNumber),
    txt(s.unitType(r.type)),
    txt(s.unitStatus(r.status), true),
    txt(r.vacantSince ? formatDate(r.vacantSince, locale) : "–", true),
    r.daysVacant === null ? txt("–", true) : count(r.daysVacant),
    money(r.marketRentBaisa, locale),
    money(r.lostRevenueBaisa, locale),
  ])

  const total: ReportCell[] = [
    txt(s.totalsRow),
    txt(""),
    txt(""),
    txt(""),
    txt(""),
    txt(""),
    money(data.totals.monthlyMarketRentBaisa, locale),
    money(data.totals.lostRevenueBaisa, locale),
  ]

  return {
    key: "vacancy",
    title: s.reportTitle("vacancy"),
    meta: meta(s, locale, ctx),
    keyFigures: [
      { label: s.figure("vacantUnits"), value: String(data.totals.vacantCount) },
      {
        label: s.figure("monthlyRentForgone"),
        value: formatMoney(data.totals.monthlyMarketRentBaisa, locale),
      },
      { label: s.figure("lostRevenue"), value: formatMoney(data.totals.lostRevenueBaisa, locale) },
    ],
    sections: [{ columns, rows, total, emptyText: s.empty("vacancy") }],
    note: s.note("vacancy"),
  }
}

// ── cheque register ──────────────────────────────────────────────────────────

const projectChequeRegister = (
  data: ChequeRegisterData,
  s: ReportStrings,
  locale: Locale,
  ctx: ProjectContext
): ReportModel => {
  const columns: ReportColumn[] = [
    { label: s.cols("chequeNumber"), align: "start", weight: 1.4 },
    { label: s.cols("bank"), align: "start", weight: 1.8 },
    { label: s.cols("unit"), align: "start", weight: 1.4 },
    { label: s.cols("tenant"), align: "start", weight: 2.2 },
    { label: s.cols("dueDate"), align: "start", weight: 1.4 },
    { label: s.cols("amount"), align: "end", weight: 1.6 },
  ]

  const sections: ReportSection[] = data.groups.map((g) => {
    const rows = g.rows.map((r) => [
      txt(r.chequeNumber),
      txt(r.bankName ?? "–", !r.bankName),
      txt(r.unitNumber ?? "–", !r.unitNumber),
      txt(displayName(r.tenantNameEn, r.tenantNameAr, locale)),
      txt(formatDate(r.dueDate, locale)),
      money(r.amountBaisa, locale),
    ])
    const total: ReportCell[] = [
      txt(`${s.chequeStatus(g.status)} · ${g.countInGroup}`),
      txt(""),
      txt(""),
      txt(""),
      txt(""),
      money(g.amountBaisa, locale),
    ]
    return {
      heading: `${s.chequeStatus(g.status)} (${g.countInGroup})`,
      columns,
      rows,
      total,
    }
  })

  if (sections.length === 0) {
    sections.push({ columns, rows: [], emptyText: s.empty("cheque-register") })
  }

  return {
    key: "cheque-register",
    title: s.reportTitle("cheque-register"),
    meta: meta(s, locale, ctx),
    keyFigures: [
      { label: s.figure("totalCheques"), value: String(data.totals.count) },
      { label: s.figure("totalAmount"), value: formatMoney(data.totals.amountBaisa, locale) },
    ],
    sections,
  }
}

// ── expense summary ──────────────────────────────────────────────────────────

const projectExpenseSummary = (
  data: ExpenseSummaryData,
  s: ReportStrings,
  locale: Locale,
  ctx: ProjectContext
): ReportModel => {
  const buildSection = (
    heading: string,
    firstCol: string,
    groups: {
      key: string
      nameEn: string
      nameAr: string | null
      count: number
      amountBaisa: number
      taxBaisa: number
      billableBaisa: number
    }[],
    labelOf: (g: { key: string; nameEn: string; nameAr: string | null }) => string
  ): ReportSection => {
    const columns: ReportColumn[] = [
      { label: firstCol, align: "start", weight: 2 },
      { label: s.cols("count"), align: "end", weight: 0.8 },
      { label: s.cols("amount"), align: "end", weight: 1.5 },
      { label: s.cols("tax"), align: "end", weight: 1.3 },
      { label: s.cols("billable"), align: "end", weight: 1.5 },
    ]
    const rows = groups.map((g) => [
      txt(labelOf(g)),
      count(g.count),
      money(g.amountBaisa, locale),
      money(g.taxBaisa, locale),
      money(g.billableBaisa, locale),
    ])
    const total: ReportCell[] = [
      txt(s.totalsRow),
      count(data.totals.count),
      money(data.totals.amountBaisa, locale),
      money(data.totals.taxBaisa, locale),
      money(data.totals.billableBaisa, locale),
    ]
    return { heading, columns, rows, total, emptyText: s.empty("expense-summary") }
  }

  return {
    key: "expense-summary",
    title: s.reportTitle("expense-summary"),
    meta: meta(s, locale, ctx),
    keyFigures: [
      { label: s.figure("totalExpenses"), value: formatMoney(data.totals.amountBaisa, locale) },
      { label: s.figure("totalTax"), value: formatMoney(data.totals.taxBaisa, locale) },
      { label: s.figure("billableToOwner"), value: formatMoney(data.totals.billableBaisa, locale) },
    ],
    sections: [
      buildSection(s.section("byCategory"), s.cols("category"), data.byCategory, (g) =>
        s.category(g.key)
      ),
      buildSection(s.section("byBuilding"), s.cols("building"), data.byBuilding, (g) =>
        displayName(g.nameEn, g.nameAr, locale) || s.unassignedBuilding
      ),
    ],
  }
}

export type ReportPayload =
  | { key: "rent-roll"; data: RentRollData }
  | { key: "collections"; data: CollectionsData }
  | { key: "vacancy"; data: VacancyData }
  | { key: "cheque-register"; data: ChequeRegisterData }
  | { key: "expense-summary"; data: ExpenseSummaryData }

export const projectReport = (
  payload: ReportPayload,
  s: ReportStrings,
  locale: Locale,
  ctx: ProjectContext
): ReportModel => {
  switch (payload.key) {
    case "rent-roll":
      return projectRentRoll(payload.data, s, locale, ctx)
    case "collections":
      return projectCollections(payload.data, s, locale, ctx)
    case "vacancy":
      return projectVacancy(payload.data, s, locale, ctx)
    case "cheque-register":
      return projectChequeRegister(payload.data, s, locale, ctx)
    case "expense-summary":
      return projectExpenseSummary(payload.data, s, locale, ctx)
  }
}
