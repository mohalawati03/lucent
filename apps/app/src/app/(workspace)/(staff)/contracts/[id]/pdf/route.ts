import { NextResponse } from "next/server"

import { isLocale, type Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { loadContractPdfData } from "@/lib/pdf/contract-data"
import { resolvePdfPageOptions } from "@/lib/pdf/page-options"
import { buildContractPdfStrings, type Messages } from "@/lib/pdf/strings"
import { renderTenancyContractPdf } from "@/lib/pdf/render"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The printable tenancy contract (§8.3), served as a real, shareable URL:
 *   GET /property/contracts/{id}/pdf?lang=ar|en
 *
 * Manager+ only. Staff are data entry and get no exports or financial surfaces
 * (§2), and the contract carries both the rent and the tenant's civil ID, which
 * §15 keeps to Owner and Manager. This mirrors the export actions, which are
 * also manager-gated. Staff still create contracts; a manager prints them.
 *
 * The renderer and its fonts load only inside this Node-runtime route, never in
 * a page bundle (§13).
 */
export const runtime = "nodejs"
// The document reflects live contract data and the office's current branding;
// it must not be cached across edits.
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

const chooseLocale = (raw: string | null, fallback: Locale): Locale =>
  isLocale(raw) ? raw : fallback

export const GET = async (request: Request, { params }: Params) => {
  const { id } = await params

  // Authorisation before any data touch: RLS is the real boundary, this is the
  // clean redirect on top of it (§15: every entry point re-checks role).
  const user = await requireProductRole("property", "manager")

  const { searchParams } = new URL(request.url)
  const viewerLocale = await resolveLocale()
  const locale = chooseLocale(searchParams.get("lang"), viewerLocale)

  // Everything the route needs comes from the session, not the request-header org
  // context: getOrgContext() reads a header the proxy sets for page navigations,
  // and in this runtime="nodejs" route handler that header is not present, so it
  // returned null and the route 404'd for owner and manager alike. Authorisation
  // is requireProductRole above (RLS is the real boundary underneath) and
  // existence is the contract row loading under the caller's own RLS.
  const supabase = await createServerSupabase()

  const loaded = await loadContractPdfData(supabase, id, user.orgId)
  if (!loaded) return new NextResponse(null, { status: 404 })

  // The slug is only ever used to name the downloaded file, and the session role
  // is not granted organizations.slug (it is a commercial column, §11). The host
  // the request arrived on IS the slug, though: {slug}.lucentsuite.com resolves
  // the workspace in the first place. Take the leading label and sanitise it to a
  // safe filename token; fall back to a generic name if the host is unusual.
  const host = request.headers.get("host") ?? ""
  const slug = host.split(":")[0].split(".")[0].replace(/[^a-z0-9-]/gi, "") || "contract"

  // Messages for the requested language, loaded directly so the document can be
  // produced in either language regardless of the viewer's own preference.
  const messages = (await import(`../../../../../../../messages/${locale}.json`))
    .default as Messages
  const strings = buildContractPdfStrings(locale, messages, loaded.data)

  const pdf = await renderTenancyContractPdf({
    locale,
    strings,
    data: loaded.data,
    branding: loaded.branding,
    // ?size= / ?orientation=: the reader's paper choice (phase 5, B), strict
    // allowlists defaulting to portrait A4.
    page: resolvePdfPageOptions(searchParams),
  })

  const fileName = `${slug}-contract-${loaded.data.contractNumber}-${locale}.pdf`

  return new NextResponse(pdf as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      // Inline so it opens in the browser's viewer, printable and shareable as a
      // URL (§8.4.2); the filename is used when the reader downloads it.
      "content-disposition": `inline; filename="${fileName}"`,
      "cache-control": "private, no-store",
    },
  })
}
