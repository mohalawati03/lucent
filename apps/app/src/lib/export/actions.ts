"use server"

import { getTranslations } from "next-intl/server"

import { orgDisplayName, requireOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { resolveLocale } from "@/i18n/locale"
import { formatDate } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import { buildWorkbookBase64, type Sheet } from "@/lib/xlsx/build"

import { EXPORT_ENTITIES, type ExportEntity, type ExportView } from "./entities"
import { exportEntitySheet, type EntityText } from "./datasets"

export type ExportFile = { fileName: string; base64: string }

/** Column headers reuse the import field labels; these few are export-only. */
const EXPORT_ONLY_COLS = new Set([
  "building",
  "owner",
  "market_rent",
  "total_units",
  "vacant_units",
  // The utility bills sheet: the register is not importable, so its own
  // dimensions have no import field to borrow a label from.
  "bill_number",
  "period_start",
  "period_end",
  "previous_reading",
  "current_reading",
  "tax_omr",
  "responsible",
  // The financial registers (contracts, payments, cheques, expenses,
  // maintenance): none of them is importable — contracts and cheques are
  // recorded inside Lucent so the ledger stays exact — so the columns their
  // tables show but no import template names carry their own labels here.
  "tenant",
  "balance_omr",
  "receipt_number",
  "received_at",
  "method",
  "reference",
  "expense_date",
  "category",
  "vendor",
  "billable_to_owner",
  "invoice",
  "title",
  "priority",
  "cost_omr",
  "created_at",
])

const isoStamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, "")

/**
 * A restrained letterhead as the first sheet: the office's name, what the file
 * is and when it was made, and the discreet Powered by Lucent line (§8.15). The
 * data sheets that follow are plain xlsx, a document is a PDF, which is a later
 * step; here the requirement is "plain xlsx where data" (§8.10).
 */
const coverSheet = (
  sheetName: string,
  title: string,
  orgName: string,
  generated: string,
  poweredBy: string
): Sheet => ({
  name: sheetName,
  rows: [[title], [orgName], [generated], [], [poweredBy]],
  widths: [48],
})

const buildText = async (): Promise<{
  locale: Awaited<ReturnType<typeof resolveLocale>>
  orgName: string
  slug: string
  entityText: EntityText
  sheetName: (e: ExportEntity) => string
  cover: (title: string) => Sheet
  archiveTitle: string
  fileTitle: (e: ExportEntity) => string
}> => {
  const [locale, org] = await Promise.all([resolveLocale(), requireOrgContext()])
  const tFields = await getTranslations({ locale, namespace: "property.import.fields" })
  const tExport = await getTranslations({ locale, namespace: "property.export" })

  const entityText: EntityText = {
    col: (key) => (EXPORT_ONLY_COLS.has(key) ? tExport(`columns.${key}`) : tFields(key)),
    yes: tExport("bool.yes"),
    no: tExport("bool.no"),
    // Dates print the way the list tables print them (formatDate, the reader's
    // locale); a missing date stays an empty cell rather than a dash, because a
    // spreadsheet filters on empty, not on typography.
    date: (value) => (value ? formatDate(String(value), locale) : null),
  }

  const orgName = orgDisplayName(org, locale)
  const generated = `${tExport("generatedOn")}: ${formatDate(new Date(), locale)}`

  return {
    locale,
    orgName,
    slug: org.slug,
    entityText,
    sheetName: (e) => tExport(`sheets.${e}`),
    cover: (title) =>
      coverSheet(tExport("coverSheet"), title, orgName, generated, tExport("poweredBy")),
    archiveTitle: tExport("archiveDocTitle"),
    fileTitle: (e) => tExport(`sheets.${e}`),
  }
}

/** Export one list entity to a single-sheet .xlsx. Manager+ only (§2). */
export const exportEntity = async (
  entity: ExportEntity,
  view: ExportView = {}
): Promise<ExportFile> => {
  await requireProductRole("property", "manager")
  const supabase = await createServerSupabase()
  const text = await buildText()

  const sheet = await exportEntitySheet(
    entity,
    supabase,
    text.sheetName(entity),
    text.entityText,
    view
  )
  const base64 = buildWorkbookBase64([text.cover(text.fileTitle(entity)), sheet], text.locale)
  return { fileName: `${text.slug}-${entity}-${isoStamp()}.xlsx`, base64 }
}

/**
 * The full-account archive (§8.10), every list entity in one workbook. It is
 * both a sales argument and the cancellation policy, so it must always be
 * available to a manager, including while the workspace is read-only. Reads are
 * chunked per entity inside exportEntitySheet's queries; a truly large account
 * (the §13 stress org) should move to a background job, which the app does not
 * have yet, see the report.
 */
export const exportArchive = async (): Promise<ExportFile> => {
  await requireProductRole("property", "manager")
  const supabase = await createServerSupabase()
  const text = await buildText()

  const sheets: Sheet[] = [text.cover(text.archiveTitle)]
  for (const entity of EXPORT_ENTITIES) {
    sheets.push(await exportEntitySheet(entity, supabase, text.sheetName(entity), text.entityText))
  }

  const base64 = buildWorkbookBase64(sheets, text.locale)
  return { fileName: `${text.slug}-archive-${isoStamp()}.xlsx`, base64 }
}
