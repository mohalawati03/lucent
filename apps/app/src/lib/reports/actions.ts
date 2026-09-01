"use server"

import { orgDisplayName, requireOrgContext } from "@/lib/org"
import { requireProductRole } from "@/lib/auth"
import { resolveLocale } from "@/i18n/locale"
import { createServerSupabase } from "@/lib/supabase/server"

import { loadReportStrings } from "./strings"
import { buildReportWorkbookBase64 } from "./xlsx"
import { isReportKey, loadReportModel, type RawFilters } from "./definitions"

export type ReportExportFile = { fileName: string; base64: string }

const isoStamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, "")

/**
 * Export one §8.9 report to Excel. Manager+ only (financial, §2): the role is
 * checked here before any read, and the report's own queries run under the
 * caller's session so RLS is the boundary underneath. The workbook is the same
 * projected model the screen and the PDF draw, so the sheet reconciles to both.
 */
export const exportReportExcel = async (
  reportKey: string,
  filters: RawFilters = {}
): Promise<ReportExportFile> => {
  await requireProductRole("property", "manager")
  if (!isReportKey(reportKey)) throw new Error("unknown report")

  const [locale, org, supabase] = await Promise.all([
    resolveLocale(),
    requireOrgContext(),
    createServerSupabase(),
  ])

  const [{ model }, strings] = await Promise.all([
    loadReportModel(supabase, reportKey, filters, locale),
    loadReportStrings(locale),
  ])

  const officeName = orgDisplayName(org, locale)
  const base64 = buildReportWorkbookBase64(model, strings, officeName, locale)

  return {
    fileName: `${org.slug}-report-${reportKey}-${isoStamp()}.xlsx`,
    base64,
  }
}
