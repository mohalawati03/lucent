import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { resolvePdfPageOptions } from "@/lib/pdf/page-options"
import { createServerSupabase } from "@/lib/supabase/server"
import { loadReportBranding } from "@/lib/reports/branding"
import { loadReportStrings } from "@/lib/reports/strings"
import { isReportKey, loadReportModel, type RawFilters } from "@/lib/reports/definitions"
import { renderReportPdf } from "@/lib/reports/pdf/render"

/**
 * A §8.9 report as a PDF on the office's letterhead, served as a real URL:
 *   GET /property/reports/pdf?report=rent-roll&building=…&from=…&to=…&status=…&lang=ar|en
 *
 * Manager+ only (financial, §2): the role is checked before any data touch and
 * RLS is the boundary under it. Everything the route needs comes from the
 * session and the resolved host, never the request-header org context, which is
 * absent in this Node-runtime handler (the step-3 bug the receipt route notes).
 * The renderer and its ~500KB font load only inside this route (§13).
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request) => {
  const user = await requireProductRole("property", "manager")

  const { searchParams } = new URL(request.url)
  const report = searchParams.get("report")
  if (!isReportKey(report)) return new NextResponse(null, { status: 404 })

  const viewerLocale = await resolveLocale()
  const locale = chooseLocale(searchParams.get("lang"), viewerLocale)

  const raw: RawFilters = {
    building: searchParams.get("building") ?? undefined,
    from: searchParams.get("from") ?? undefined,
    to: searchParams.get("to") ?? undefined,
    status: searchParams.get("status") ?? undefined,
    // The screen's column order rides on the link (phase 6, B4), so the paper
    // copy comes out in the order the manager was looking at.
    sort: searchParams.get("sort") ?? undefined,
    dir: searchParams.get("dir") ?? undefined,
  }

  const supabase = await createServerSupabase()

  const [{ model }, branding, strings] = await Promise.all([
    loadReportModel(supabase, report, raw, locale),
    loadReportBranding(supabase, user.orgId, locale),
    loadReportStrings(locale),
  ])

  // ?size= / ?orientation= are the reader's paper choice (phase 5, B), strict
  // allowlists with the reports' own landscape-A4 default.
  const page = resolvePdfPageOptions(searchParams, { size: "A4", orientation: "landscape" })

  const pdf = await renderReportPdf({ locale, model, branding, strings, page })

  // The Host the request arrived on IS the slug ({slug}.lucentsuite.com); the
  // session role holds no organizations.slug grant. Sanitise the leading label.
  const host = request.headers.get("host") ?? ""
  const slug = host.split(":")[0].split(".")[0].replace(/[^a-z0-9-]/gi, "") || "report"
  const stamp = new Date().toISOString().slice(0, 10)
  const fileName = `${slug}-report-${report}-${stamp}-${locale}.pdf`

  return new NextResponse(pdf as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${fileName}"`,
      "cache-control": "private, no-store",
    },
  })
}
