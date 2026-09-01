import type { Locale } from "@/i18n/config"
import { formatBaisa } from "@/lib/format"

/**
 * The one shape every §8.9 report is projected into before it is drawn. A report
 * loader returns typed rows; a projector turns those rows, plus the reader's
 * strings, into this neutral model; and the three renderers, the on-screen
 * table, the PDF and the Excel workbook, each consume the same model. Building
 * every surface from one structure is what lets a report reconcile: the total on
 * the screen, in the PDF and in the sheet are the same cell, computed once.
 *
 * A money cell carries both its formatted `text` (Western digits, three
 * decimals, from lib/format, never a client round of a float) and the bare `num`
 * an Excel cell needs to stay summable in the sheet. Text surfaces read `text`;
 * the workbook reads `num` when present so a manager can total a column in Excel.
 */

export type Align = "start" | "end"

export type ReportCell = {
  text: string
  /** OMR value for an Excel cell (baisa ÷ 1000). Absent for non-money cells. */
  num?: number | null
  /** A secondary figure the on-screen and PDF tables render in a muted tone. */
  muted?: boolean
}

export type ReportColumn = {
  label: string
  align: Align
  /** Relative flex weight for the PDF; the sheet and the screen size themselves. */
  weight?: number
}

export type ReportSection = {
  heading?: string
  columns: ReportColumn[]
  rows: ReportCell[][]
  /** A trailing totals row, same arity as `columns`, drawn with a top rule. */
  total?: ReportCell[]
  /** Shown in place of the table when there are no rows. */
  emptyText?: string
}

export type ReportKeyFigure = { label: string; value: string }
export type ReportMeta = { label: string; value: string }

export type ReportModel = {
  key: string
  title: string
  /** Period, scope (building or "all buildings") and the prepared-on date. */
  meta: ReportMeta[]
  /** The headline numbers an office reads first (§12): totals, rates, counts. */
  keyFigures: ReportKeyFigure[]
  sections: ReportSection[]
  /** A short definition line, e.g. the lost-revenue formula, stated on the report. */
  note?: string
}

/** A plain text cell. */
export const txt = (text: string, muted = false): ReportCell => ({ text, muted })

/** A money cell: formatted for text surfaces, bare OMR number for the sheet. */
export const money = (
  baisa: number | string | null | undefined,
  locale: Locale,
  muted = false
): ReportCell => {
  const n = baisa === null || baisa === undefined ? 0 : Number(baisa)
  const value = Number.isFinite(n) ? n : 0
  return { text: formatBaisa(value, locale), num: value / 1000, muted }
}

/** An integer count cell, kept numeric for the sheet. */
export const count = (value: number, muted = false): ReportCell => ({
  text: String(value),
  num: value,
  muted,
})
