import "server-only"

import * as XLSX from "xlsx"

import type { Locale } from "@/i18n/config"

/**
 * The one place SheetJS is touched. Everything that builds or reads a workbook,
 * templates, list exports, the full-account archive and the import parser, goes
 * through here, so xlsx is loaded on the server only and never ships to the
 * browser (§13: heavy libraries stay off the client bundle).
 */

export type Sheet = {
  name: string
  /** First row is the header; every later row is a record. */
  rows: (string | number | null)[][]
  /** Column widths in characters; falls back to a sensible default. */
  widths?: number[]
}

export const MAX_SHEET_NAME = 31

/** Excel forbids these in a sheet name and caps it at 31 characters. */
export const safeSheetName = (name: string): string =>
  name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, MAX_SHEET_NAME) || "Sheet"

const workbookViews = (locale: Locale) =>
  locale === "ar" ? [{ RTL: true }] : [{ RTL: false }]

/**
 * Build an .xlsx as base64, ready to hand to the browser as a download. RTL is
 * set on the workbook view for Arabic so the sheet opens right-to-left in Excel
 * and Numbers (§5: exports must render correctly in Arabic, table layout and
 * all), which the community build supports at the workbook-view level.
 */
export const buildWorkbookBase64 = (sheets: Sheet[], locale: Locale): string => {
  const wb = XLSX.utils.book_new()
  wb.Workbook = { Views: workbookViews(locale) }

  const usedNames = new Set<string>()
  for (const sheet of sheets) {
    let name = safeSheetName(sheet.name)
    let n = 2
    while (usedNames.has(name.toLowerCase())) {
      name = safeSheetName(`${sheet.name} ${n++}`)
    }
    usedNames.add(name.toLowerCase())

    const ws = XLSX.utils.aoa_to_sheet(sheet.rows)
    const columnCount = sheet.rows.reduce((max, r) => Math.max(max, r.length), 0)
    ws["!cols"] = Array.from({ length: columnCount }, (_, i) => ({
      wch: sheet.widths?.[i] ?? 18,
    }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }

  return XLSX.write(wb, { type: "base64", bookType: "xlsx" })
}

export type ParsedSheet = {
  sheetName: string
  headers: string[]
  /** One object per data row, keyed by header text (everything as trimmed strings). */
  rows: Record<string, string>[]
}

/**
 * Read the first non-empty sheet of an uploaded .xlsx or .csv into headers and
 * string-keyed rows for the mapping UI. Blank rows are dropped; a duplicated
 * header is suffixed so it stays addressable.
 */
export const readWorkbook = (buffer: ArrayBuffer): ParsedSheet => {
  const wb = XLSX.read(buffer, { type: "array", cellDates: false })
  const sheetName = wb.SheetNames[0]
  const ws = sheetName ? wb.Sheets[sheetName] : undefined
  if (!ws) return { sheetName: "", headers: [], rows: [] }

  const aoa = XLSX.utils.sheet_to_json<(string | number)[]>(ws, {
    header: 1,
    blankrows: false,
    defval: "",
    raw: false,
  })
  if (aoa.length === 0) return { sheetName, headers: [], rows: [] }

  const seen = new Map<string, number>()
  const headers = (aoa[0] as (string | number)[]).map((h, i) => {
    const base = String(h ?? "").trim() || `column ${i + 1}`
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count === 0 ? base : `${base} (${count + 1})`
  })

  const rows: Record<string, string>[] = []
  for (let r = 1; r < aoa.length; r++) {
    const cells = aoa[r] as (string | number)[]
    const record: Record<string, string> = {}
    let hasValue = false
    headers.forEach((header, c) => {
      const value = cells[c]
      const text = value === null || value === undefined ? "" : String(value).trim()
      record[header] = text
      if (text !== "") hasValue = true
    })
    if (hasValue) rows.push(record)
  }

  return { sheetName, headers, rows }
}
