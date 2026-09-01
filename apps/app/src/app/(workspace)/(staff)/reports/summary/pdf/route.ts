import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getDashboardMetrics } from "@/lib/dashboard"
import { displayName, formatDate, formatMoney, formatPercent } from "@/lib/format"
import { resolvePdfPageOptions } from "@/lib/pdf/page-options"
import { loadReportBranding } from "@/lib/reports/branding"
import { loadChequeRegister } from "@/lib/reports/queries/cheque-register"
import { loadExpenseSummary } from "@/lib/reports/queries/expense-summary"
import { loadRentRoll } from "@/lib/reports/queries/rent-roll"
import { loadVacancy } from "@/lib/reports/queries/vacancy"
import { loadReportStrings } from "@/lib/reports/strings"
import { createServerSupabase } from "@/lib/supabase/server"

import type { SummaryPdfModel } from "@/components/property/reports/pdf/summary-document"
import { renderSummaryPdf } from "@/components/property/reports/pdf/summary-render"
import { loadSummaryStrings } from "@/components/property/reports/pdf/summary-strings"

/**
 * THE SUMMARY REPORT AS A PDF (founder note 66) — a real, openable URL, the
 * exact contract of the tabular reports' /reports/pdf route:
 *   GET /reports/summary/pdf?lang=ar|en&size=A4|LETTER&orientation=…
 *
 * Manager+ only (financial, §2): the role is checked before any data touch
 * and RLS is the boundary under it. The reads are the SAME sources the
 * on-screen summary band runs — the 15-minute dashboard precompute plus the
 * individual reports' own query modules — so the paper can never disagree
 * with the screen it prints (§13: no new aggregates). The renderer and its
 * ~500KB font load only inside this Node-runtime route.
 *
 * Portrait A4 by default: this is a page of charts read top-to-bottom, not a
 * wide ledger, so it takes the app-wide portrait default rather than the
 * tabular reports' landscape one.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

/** The fixed trailing-30-day window the band's expense card reads. */
const expenseWindow = (): { from: string; to: string } => {
  const now = new Date()
  const to = now.toISOString().slice(0, 10)
  const start = new Date(now)
  start.setUTCDate(start.getUTCDate() - 29)
  return { from: start.toISOString().slice(0, 10), to }
}

export const GET = async (request: Request) => {
  const user = await requireProductRole("property", "manager")

  const { searchParams } = new URL(request.url)
  const viewerLocale = await resolveLocale()
  const locale = chooseLocale(searchParams.get("lang"), viewerLocale)

  const supabase = await createServerSupabase()
  const window = expenseWindow()

  const [metrics, rentRoll, vacancy, cheques, expenses, branding, strings, sums] =
    await Promise.all([
      getDashboardMetrics(supabase),
      loadRentRoll(supabase, {}),
      loadVacancy(supabase, {}),
      loadChequeRegister(supabase, {}),
      loadExpenseSummary(supabase, { from: window.from, to: window.to }),
      loadReportBranding(supabase, user.orgId, locale),
      loadReportStrings(locale),
      loadSummaryStrings(locale),
    ])

  const money = (v: number | string) => formatMoney(v, locale)
  const monthShort = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return new Intl.DateTimeFormat(
      locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
      { month: "short" }
    ).format(d)
  }

  // ── the same shapes the band computes, formatted once for print ──────────
  const collectionsPoints = (metrics?.collectionsSeries ?? []).map((p) => ({
    label: monthShort(p.month),
    expectedBaisa: Number(p.expected_baisa),
    collectedBaisa: Number(p.collected_baisa),
  }))

  const occupancyTrend = (metrics?.occupancySeries ?? []).map((p) => ({
    label: monthShort(p.month),
    percent: p.occupancy_percent,
  }))
  const occupancyNow =
    metrics && metrics.totalUnits > 0
      ? Math.round((metrics.occupiedUnits / metrics.totalUnits) * 100)
      : null

  /* Per-building occupancy from the rent roll's rows — occupied is "holds a
     live contract", the one canonical rule, so these rails can never disagree
     with the vacancy report beside them. */
  const byBuilding = new Map<string, { name: string; occupied: number; total: number }>()
  for (const row of rentRoll.rows) {
    const name =
      displayName(row.buildingNameEn, row.buildingNameAr, locale) ||
      strings.unassignedBuilding
    const entry = byBuilding.get(row.buildingId) ?? { name, occupied: 0, total: 0 }
    entry.total += 1
    if (row.contractNumber !== null) entry.occupied += 1
    byBuilding.set(row.buildingId, entry)
  }
  const buildings = [...byBuilding.values()].sort((a, b) =>
    a.name.localeCompare(b.name, locale)
  )

  const headline: SummaryPdfModel["headline"] = []
  if (metrics) {
    headline.push(
      { label: sums.collections.statLabel, value: money(metrics.collectedThisMonthBaisa) },
      { label: sums.outstanding, value: money(metrics.outstandingBaisa) }
    )
    // The occupancy cell only when there are units to occupy — a placeholder
    // glyph on a printed paper is noise, not a figure.
    if (occupancyNow !== null) {
      headline.push({
        label: sums.occupancy.title,
        value: formatPercent(occupancyNow, locale),
      })
    }
  }
  headline.push({
    label: strings.figure("contractedRent"),
    value: money(rentRoll.totals.contractedRentBaisa),
  })

  const model: SummaryPdfModel = {
    title: sums.title,
    meta: [
      { label: strings.meta.scope, value: strings.meta.allBuildings },
      { label: strings.meta.preparedOn, value: formatDate(new Date(), locale) },
    ],
    headline,
    empty: sums.empty,
    collections: {
      heading: sums.collections.title,
      statLabel: sums.collections.statLabel,
      stat: metrics ? money(metrics.collectedThisMonthBaisa) : "—",
      legend: {
        collected: sums.collections.collected,
        expected: sums.collections.expected,
      },
      points: collectionsPoints,
    },
    expenses: {
      heading: sums.expenses.title,
      windowNote: sums.expenses.windowNote,
      totalLabel: sums.expenses.totalLabel,
      total: money(expenses.totals.amountBaisa),
      groups: expenses.byCategory.map((g) => ({
        label: strings.category(g.key),
        amountBaisa: g.amountBaisa,
        amount: money(g.amountBaisa),
      })),
    },
    occupancy: {
      heading: sums.occupancy.title,
      now:
        occupancyNow === null
          ? null
          : `${formatPercent(occupancyNow, locale)} · ${metrics?.occupiedUnits ?? 0}/${metrics?.totalUnits ?? 0}`,
      trend: occupancyTrend,
      byBuildingHeading: `${sums.occupancy.title} · ${strings.section("byBuilding")}`,
      buildings,
    },
    cheques: {
      heading: strings.reportTitle("cheque-register"),
      countLabel: strings.figure("totalCheques"),
      count: cheques.totals.count,
      totalAmount: money(cheques.totals.amountBaisa),
      groups: cheques.groups.map((g) => ({
        label: strings.chequeStatus(g.status),
        count: g.countInGroup,
        amount: money(g.amountBaisa),
        value: g.countInGroup,
      })),
    },
    rentRoll: {
      heading: strings.reportTitle("rent-roll"),
      figures: [
        { label: strings.figure("units"), value: String(rentRoll.totals.unitCount) },
        { label: strings.figure("occupied"), value: String(rentRoll.totals.occupiedCount) },
        { label: strings.figure("vacant"), value: String(rentRoll.totals.vacantCount) },
        {
          label: strings.figure("contractedRent"),
          value: money(rentRoll.totals.contractedRentBaisa),
        },
        {
          label: strings.figure("lostRevenue"),
          value: money(vacancy.totals.lostRevenueBaisa),
        },
      ],
    },
    note: strings.note("vacancy"),
  }

  // Portrait A4 default — see the header note.
  const page = resolvePdfPageOptions(searchParams, { size: "A4", orientation: "portrait" })

  const pdf = await renderSummaryPdf({ locale, model, branding, strings, page })

  // Same filename convention as the tabular reports' route: the Host IS the
  // slug ({slug}.lucentsuite.com); sanitise the leading label.
  const host = request.headers.get("host") ?? ""
  const slug = host.split(":")[0].split(".")[0].replace(/[^a-z0-9-]/gi, "") || "report"
  const stamp = new Date().toISOString().slice(0, 10)
  const fileName = `${slug}-report-summary-${stamp}-${locale}.pdf`

  return new NextResponse(pdf as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${fileName}"`,
      "cache-control": "private, no-store",
    },
  })
}
