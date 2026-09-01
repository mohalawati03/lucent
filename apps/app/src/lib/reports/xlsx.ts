import "server-only"

import type { Locale } from "@/i18n/config"
import { buildWorkbookBase64, type Sheet } from "@/lib/xlsx/build"

import type { ReportCell, ReportModel } from "./model"
import type { ReportStrings } from "./strings"

/**
 * A report as an .xlsx (§8.9, §8.10): a restrained letterhead cover, the key
 * figures, then one plain-data sheet per section, "on-brand where a document,
 * plain data where a sheet". Money cells carry a bare OMR number so a manager can
 * total a column in Excel; everything else is the same text the screen and the
 * PDF show, so the three surfaces reconcile. Arabic gets a right-to-left
 * workbook view through buildWorkbookBase64 (§5).
 */

/** An Excel value from a report cell: the bare number for money/counts, else text. */
const cellValue = (cell: ReportCell): string | number | null =>
  typeof cell.num === "number" ? cell.num : cell.text

const sectionToSheet = (
  name: string,
  columns: ReportModel["sections"][number]["columns"],
  rows: ReportCell[][],
  total: ReportCell[] | undefined
): Sheet => {
  const header = columns.map((c) => c.label)
  const body = rows.map((r) => r.map(cellValue))
  const totalRow = total ? [total.map(cellValue)] : []
  return {
    name,
    rows: [header, ...body, ...totalRow],
    widths: columns.map((c) => Math.max(12, Math.round((c.weight ?? 1) * 12))),
  }
}

export const buildReportWorkbookBase64 = (
  model: ReportModel,
  strings: ReportStrings,
  officeName: string,
  locale: Locale
): string => {
  // Cover: title, office, the same meta the PDF prints, then the key figures.
  const coverRows: (string | number | null)[][] = [
    [model.title],
    [officeName],
    ...model.meta.map((m) => [`${m.label}: ${m.value}`]),
    [],
    [strings.sheet.figures],
    ...model.keyFigures.map((f) => [f.label, f.value]),
  ]
  if (model.note) coverRows.push([], [model.note])
  coverRows.push([], [strings.poweredBy])

  const cover: Sheet = { name: strings.sheet.cover, rows: coverRows, widths: [40, 28] }

  const sheets: Sheet[] = [cover]
  model.sections.forEach((section, i) => {
    // A section without its own heading (single-table reports) takes the report
    // title as its sheet name; headings (collections, expenses, cheque groups)
    // name their own sheet, de-duplicated by buildWorkbookBase64.
    const name = section.heading ?? model.title
    sheets.push(
      sectionToSheet(
        name || `${strings.sheet.figures} ${i + 1}`,
        section.columns,
        section.rows,
        section.total
      )
    )
  })

  return buildWorkbookBase64(sheets, locale)
}
