import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Locale } from "@/i18n/config"
import { displayName } from "@/lib/format"

import { resolvePeriod, isValidDate, type Period } from "./period"
import { defaultReportDir, resolveReportSort, sortReportModel } from "./sort"
import { loadReportStrings } from "./strings"
import {
  projectReport,
  type ProjectContext,
  type ReportKey,
  type ReportPayload,
} from "./projectors"
import type { ReportModel } from "./model"
import { loadRentRoll } from "./queries/rent-roll"
import { loadCollections } from "./queries/collections"
import { loadVacancy } from "./queries/vacancy"
import { loadChequeRegister } from "./queries/cheque-register"
import { loadExpenseSummary } from "./queries/expense-summary"

/**
 * The registry that binds a report key to its loader and its filter shape, so
 * the page, the PDF route and the Excel action all resolve one report the same
 * way. Every report here is manager+ (financial, §2); each caller gates on the
 * role before calling in, and the loaders run under the caller's session client
 * so RLS is the boundary underneath.
 */

export const REPORT_KEYS: ReportKey[] = [
  "rent-roll",
  "collections",
  "vacancy",
  "cheque-register",
  "expense-summary",
]

export const isReportKey = (value: string | null | undefined): value is ReportKey =>
  !!value && (REPORT_KEYS as string[]).includes(value)

/** Which filter controls a report shows (§8.9). Drives the on-screen filter bar. */
export type ReportFilterSpec = {
  building: boolean
  /** A defaulted from/to period (current month) used to bound the query. */
  period: boolean
  /** A cheque-status picker (cheque register only). */
  status: boolean
  /** A free from/to due-date range that is NOT defaulted (cheque register). */
  dateRange: boolean
}

export const REPORT_FILTERS: Record<ReportKey, ReportFilterSpec> = {
  "rent-roll": { building: true, period: false, status: false, dateRange: false },
  collections: { building: true, period: true, status: false, dateRange: false },
  vacancy: { building: true, period: false, status: false, dateRange: false },
  "cheque-register": { building: true, period: false, status: true, dateRange: true },
  "expense-summary": { building: true, period: true, status: false, dateRange: false },
}

export type RawFilters = {
  building?: string
  from?: string
  to?: string
  status?: string
  /**
   * The column index the reader clicked in the table head, and its direction
   * (phase 6, B4). They ride with the filters rather than beside them so the
   * PDF link and the Excel export, which are built from this same object, carry
   * the order the office is looking at.
   */
  sort?: string
  dir?: string
}

export type ResolvedFilters = {
  building: string | null
  period: Period | null
  /** The applied due-date range for the cheque register (validated, may be null). */
  from: string | null
  to: string | null
  status: string | null
}

const CHEQUE_STATUSES = [
  "pending",
  "deposited",
  "cleared",
  "bounced",
  "replaced",
  "returned",
  "cancelled",
]

export const resolveFilters = (key: ReportKey, raw: RawFilters): ResolvedFilters => {
  const spec = REPORT_FILTERS[key]
  const building = spec.building && raw.building ? raw.building : null
  const period = spec.period ? resolvePeriod(raw.from, raw.to) : null
  const from = spec.dateRange && isValidDate(raw.from) ? raw.from : null
  const to = spec.dateRange && isValidDate(raw.to) ? raw.to : null
  const status =
    spec.status && raw.status && CHEQUE_STATUSES.includes(raw.status) ? raw.status : null
  return { building, period, from, to, status }
}

const resolveBuildingName = async (
  supabase: SupabaseClient,
  buildingId: string | null,
  locale: Locale
): Promise<string | null> => {
  if (!buildingId) return null
  const { data } = await supabase
    .from("buildings")
    .select("name_en, name_ar")
    .eq("id", buildingId)
    .is("deleted_at", null)
    .maybeSingle()
  const row = data as { name_en: string; name_ar: string | null } | null
  if (!row) return null
  return displayName(row.name_en, row.name_ar, locale)
}

const loadPayload = async (
  supabase: SupabaseClient,
  key: ReportKey,
  f: ResolvedFilters,
  locale: Locale
): Promise<ReportPayload> => {
  switch (key) {
    case "rent-roll":
      return { key, data: await loadRentRoll(supabase, { building: f.building }) }
    case "collections":
      return {
        key,
        data: await loadCollections(
          supabase,
          { building: f.building, ...(f.period ?? resolvePeriod(null, null)) },
          locale
        ),
      }
    case "vacancy":
      return { key, data: await loadVacancy(supabase, { building: f.building }) }
    case "cheque-register":
      return {
        key,
        data: await loadChequeRegister(supabase, {
          building: f.building,
          status: f.status,
          from: f.from,
          to: f.to,
        }),
      }
    case "expense-summary":
      return {
        key,
        data: await loadExpenseSummary(supabase, {
          building: f.building,
          ...(f.period ?? resolvePeriod(null, null)),
        }),
      }
  }
}

/**
 * Load one report and project it to the neutral model in the reader's language.
 * The single entry point behind the on-screen table, the PDF and the sheet.
 */
export const loadReportModel = async (
  supabase: SupabaseClient,
  key: ReportKey,
  raw: RawFilters,
  locale: Locale
): Promise<{ model: ReportModel; filters: ResolvedFilters }> => {
  const filters = resolveFilters(key, raw)
  const [strings, buildingName, payload] = await Promise.all([
    loadReportStrings(locale),
    resolveBuildingName(supabase, filters.building, locale),
    loadPayload(supabase, key, filters, locale),
  ])

  const ctx: ProjectContext = {
    buildingName,
    period: filters.period,
    nowIso: new Date().toISOString(),
  }

  const projected = projectReport(payload, strings, locale, ctx)

  /* The reader's chosen column, applied to the projected model so all three
     renderers draw the same order. The column count comes from the report's own
     first section, so a hand-edited index that no report has is simply ignored;
     a column's default direction (figures largest-first) is resolved from that
     same section, which is why the URL can stay clean until the arrow is
     flipped. */
  const column = resolveReportSort(raw.sort, projected.sections[0]?.columns.length ?? 0)
  const fallbackDir =
    column === null
      ? "asc"
      : defaultReportDir(projected.sections[0]?.columns[column]?.align ?? "start")
  const dir = raw.dir === "asc" || raw.dir === "desc" ? raw.dir : fallbackDir

  return { model: sortReportModel(projected, column, dir, locale), filters }
}
