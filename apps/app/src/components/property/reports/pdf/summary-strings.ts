import "server-only"

import type { Locale } from "@/i18n/config"

/**
 * The handful of labels the SUMMARY PDF needs beyond ReportStrings (§5: every
 * string through the message files, in both languages). The tabular reports'
 * loader (lib/reports/strings.ts) covers the shared vocabulary — figures,
 * sections, cheque statuses, expense categories, the letterhead footer — but
 * the summary's own headings live under `property.reports.overview` and
 * `hub.summary`, which that loader deliberately does not expose. Same
 * approach for the same reason: the JSON is read directly rather than through
 * getTranslations, because the paper can be produced in the OTHER language
 * (?lang=) while getTranslations stays pinned to the request's locale.
 */

export type SummaryStrings = {
  /** "Summary" — the document title, from hub.summary.title. */
  title: string
  /** "Nothing to chart yet." — stands in for any chart whose source is empty. */
  empty: string
  collections: {
    title: string
    statLabel: string
    expected: string
    collected: string
  }
  expenses: { title: string; windowNote: string; totalLabel: string }
  occupancy: { title: string; series: string }
  outstanding: string
  vacancyCost: string
}

type Dict = Record<string, unknown>

const dict = (parent: Dict, key: string): Dict => (parent[key] as Dict) ?? {}
const str = (parent: Dict, key: string, fallback: string): string => {
  const value = parent[key]
  return typeof value === "string" ? value : fallback
}

export const buildSummaryStrings = (messages: Dict): SummaryStrings => {
  const reports = dict(dict(messages, "property"), "reports")
  const overview = dict(reports, "overview")
  const collections = dict(overview, "collections")
  const expenses = dict(overview, "expenses")
  const occupancy = dict(overview, "occupancy")
  const headline = dict(overview, "headline")
  const vacancyCost = dict(overview, "vacancyCost")
  const summary = dict(dict(reports, "hub"), "summary")

  return {
    title: str(summary, "title", "Summary"),
    empty: str(overview, "empty", "Nothing to chart yet."),
    collections: {
      title: str(collections, "title", "Collections trend"),
      statLabel: str(collections, "statLabel", "Collected this month"),
      expected: str(collections, "expected", "Expected"),
      collected: str(collections, "collected", "Collected"),
    },
    expenses: {
      title: str(expenses, "title", "Expense mix"),
      windowNote: str(expenses, "windowNote", "Last 30 days"),
      totalLabel: str(expenses, "totalLabel", "Total expenses"),
    },
    occupancy: {
      title: str(occupancy, "title", "Occupancy"),
      series: str(occupancy, "series", "Occupancy"),
    },
    outstanding: str(headline, "outstanding", "Outstanding now"),
    vacancyCost: str(vacancyCost, "title", "Vacancy cost"),
  }
}

/** Load the messages JSON for a locale and build the summary's strings. */
export const loadSummaryStrings = async (locale: Locale): Promise<SummaryStrings> => {
  const messages = (await import(`../../../../../messages/${locale}.json`))
    .default as Dict
  return buildSummaryStrings(messages)
}
