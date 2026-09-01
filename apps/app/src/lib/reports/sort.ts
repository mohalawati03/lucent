import type { Locale } from "@/i18n/config"

import type { ReportCell, ReportModel } from "./model"

/**
 * Ordering a projected report by one of its own columns (phase 6, B4).
 *
 * The five report tables were the last dense tables in the product whose
 * headings could not be clicked: the office could filter a cheque register to
 * one building but not put the largest cheques first, which is the whole reason
 * anyone opens it. This is the shared header's server half.
 *
 * It sorts the MODEL, not the query, and it runs inside `loadReportModel` — so
 * the screen, the PDF and the Excel workbook are all drawn from the same
 * ordered structure and cannot disagree about row order any more than they
 * already disagree about totals (they do not). A report is a fixed projection
 * that is loaded whole, so there is no page boundary an ordering could skip
 * rows across.
 *
 * Rules the office would expect from a paper ledger:
 *  · A money or count cell sorts by its `num`, never by its formatted text
 *    ("1,200.000" beside "980.000" sorts wrong as a string).
 *  · A cell with no figure at all (a printed "–") sinks to the bottom in BOTH
 *    directions. It is an absence, not a small number.
 *  · Text sorts in the reader's own language, so Arabic names collate as
 *    Arabic.
 *  · The order is stable: equal cells keep the projector's own order, which is
 *    the report's meaningful default (due date, floor, month).
 *  · A grouped report (the cheque register's status blocks) is ordered WITHIN
 *    each block. The blocks are the report's structure and each carries its own
 *    total; re-ordering across them would detach every total from its rows.
 */

/** Which column a report is ordered by, or null for the projector's own order. */
export const resolveReportSort = (
  raw: string | undefined,
  columnCount: number
): number | null => {
  if (!raw) return null
  const index = Number(raw)
  if (!Number.isInteger(index) || index < 0 || index >= columnCount) return null
  return index
}

/** The direction a column defaults to: figures read largest-first, text A→Z. */
export const defaultReportDir = (align: "start" | "end"): "asc" | "desc" =>
  align === "end" ? "desc" : "asc"

const compare = (a: ReportCell, b: ReportCell, locale: Locale): number => {
  const an = typeof a.num === "number" ? a.num : null
  const bn = typeof b.num === "number" ? b.num : null
  if (an !== null && bn !== null) return an - bn
  return a.text.localeCompare(b.text, locale, { numeric: true })
}

/** True when a cell holds nothing to order by, so it belongs at the bottom. */
const isBlank = (cell: ReportCell): boolean =>
  typeof cell.num !== "number" && cell.text.trim().replace(/^[–—-]$/, "") === ""

export const sortReportModel = (
  model: ReportModel,
  column: number | null,
  dir: "asc" | "desc",
  locale: Locale
): ReportModel => {
  if (column === null) return model
  const factor = dir === "desc" ? -1 : 1

  return {
    ...model,
    sections: model.sections.map((section) => {
      if (column >= section.columns.length) return section
      // decorate/sort/undecorate: the index keeps equal rows in projector order.
      const ordered = section.rows
        .map((row, index) => ({ row, index }))
        .sort((a, z) => {
          const ac = a.row[column]
          const zc = z.row[column]
          if (!ac || !zc) return a.index - z.index
          const aBlank = isBlank(ac)
          const zBlank = isBlank(zc)
          // A missing figure sinks in both directions, so flipping the arrow
          // never parades the empty rows to the top.
          if (aBlank !== zBlank) return aBlank ? 1 : -1
          if (aBlank && zBlank) return a.index - z.index
          const byCell = compare(ac, zc, locale) * factor
          return byCell !== 0 ? byCell : a.index - z.index
        })
        .map((entry) => entry.row)

      return { ...section, rows: ordered }
    }),
  }
}
