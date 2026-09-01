import type { Locale } from "@/i18n/config"

/**
 * Every label a report prints, resolved once for a target language and handed as
 * a plain object to the pure projectors, so the on-screen table, the PDF and the
 * Excel workbook all draw from one set of strings (§5: every string through
 * next-intl, in both message files). Enum values, cheque status, expense
 * category, unit type, payment frequency, are localised here rather than shown
 * raw, so an Arabic report reads Arabic throughout.
 *
 * The strings are read directly from the loaded messages JSON, NOT through
 * getTranslations, because a report can be produced in a language other than the
 * viewer's (an English copy of an Arabic owner's report). getTranslations in a
 * route handler is pinned to the request's own locale (the request config loads
 * one locale's messages), so a ?lang override would silently come back in the
 * viewer's language. Loading the target locale's JSON is the same approach the
 * receipt and owner-statement PDFs use.
 */

export type ReportStrings = {
  poweredBy: string
  page: (page: number, total: number) => string
  meta: { period: string; scope: string; allBuildings: string; preparedOn: string }
  totalsRow: string
  sheet: { cover: string; figures: string }
  cols: (key: string) => string
  figure: (key: string) => string
  section: (key: string) => string
  empty: (reportKey: string) => string
  note: (reportKey: string) => string
  vacantTenant: string
  unassignedBuilding: string
  reportTitle: (reportKey: string) => string
  unitType: (value: string) => string
  unitStatus: (value: string) => string
  chequeStatus: (value: string) => string
  frequency: (value: string) => string
  category: (value: string) => string
}

type Dict = Record<string, unknown>

const REPORT_TITLE_KEY: Record<string, [string, string]> = {
  "rent-roll": ["hub", "rentRoll"],
  collections: ["hub", "collections"],
  vacancy: ["hub", "vacancy"],
  "cheque-register": ["hub", "chequeRegister"],
  "expense-summary": ["hub", "expenseSummary"],
}

const EMPTY_KEY: Record<string, string> = {
  "rent-roll": "rentRoll",
  collections: "collections",
  vacancy: "vacancy",
  "cheque-register": "chequeRegister",
  "expense-summary": "expenseSummary",
}

const NOTE_KEY: Record<string, string> = {
  vacancy: "lostRevenue",
  collections: "collections",
}

/** Build the report strings from an already-loaded messages object. */
export const buildReportStrings = (messages: Dict): ReportStrings => {
  const root = ((messages.property as Dict)?.reports ?? {}) as Dict

  const branch = (name: string): Dict => (root[name] as Dict) ?? {}
  const leaf = (name: string, key: string, fallback = key): string => {
    const value = branch(name)[key]
    return typeof value === "string" ? value : fallback
  }
  const top = (key: string, fallback = key): string => {
    const value = root[key]
    return typeof value === "string" ? value : fallback
  }

  const meta = branch("meta")
  const sheet = branch("sheet")
  const hub = branch("hub")

  return {
    poweredBy: top("poweredBy"),
    page: (page, total) =>
      top("page", "Page {page} of {total}")
        .replace("{page}", String(page))
        .replace("{total}", String(total)),
    meta: {
      period: (meta.period as string) ?? "Period",
      scope: (meta.scope as string) ?? "Scope",
      allBuildings: (meta.allBuildings as string) ?? "All buildings",
      preparedOn: (meta.preparedOn as string) ?? "Prepared",
    },
    totalsRow: top("totalsRow", "Total"),
    sheet: {
      cover: (sheet.cover as string) ?? "About",
      figures: (sheet.figures as string) ?? "Key figures",
    },
    cols: (key) => leaf("cols", key),
    figure: (key) => leaf("figures", key),
    section: (key) => leaf("sections", key),
    empty: (reportKey) => leaf("empty", EMPTY_KEY[reportKey] ?? "rentRoll", ""),
    note: (reportKey) => {
      const k = NOTE_KEY[reportKey]
      return k ? leaf("notes", k, "") : ""
    },
    vacantTenant: top("vacantTenant", "Vacant"),
    unassignedBuilding: top("unassignedBuilding", "Unassigned"),
    reportTitle: (reportKey) => {
      const path = REPORT_TITLE_KEY[reportKey]
      if (!path) return top("title", "Report")
      const group = (hub[path[1]] as Dict) ?? {}
      return (group.title as string) ?? top("title", "Report")
    },
    unitType: (value) => leaf("unitType", value),
    unitStatus: (value) => leaf("unitStatus", value),
    chequeStatus: (value) => leaf("chequeStatus", value),
    frequency: (value) => leaf("frequency", value),
    category: (value) => leaf("category", value),
  }
}

/** Load the messages JSON for a locale and build its report strings. */
export const loadReportStrings = async (locale: Locale): Promise<ReportStrings> => {
  const messages = (await import(`../../../messages/${locale}.json`)).default as Dict
  return buildReportStrings(messages)
}
